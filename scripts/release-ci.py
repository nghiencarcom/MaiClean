"""CI builds use the next public patch version without writing back to main."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
import sys
import time
import urllib.request as http
import zipfile

origin = "https://login.maivideo.top"
env = os.environ
opener = http.build_opener()
opener.addheaders = [("User-Agent", "MaiClean-Release/1.0")]
http.install_opener(opener)
out = Path("out")


def get(url, token=None):
    headers = {"Authorization": "Bearer " + token} if token else {}
    with http.urlopen(http.Request(url, headers=headers), timeout=30) as response:
        return json.load(response)


def stamp(version):
    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version):
        raise ValueError("Invalid version")
    old = json.loads(Path("src-tauri/tauri.conf.json").read_text(encoding="utf8"))["version"]

    pkg_path = Path("package.json")
    pkg_path.write_text(
        pkg_path.read_text(encoding="utf8").replace(f'"{old}"', f'"{version}"', 1),
        encoding="utf8",
    )

    pkg_lock_path = Path("package-lock.json")
    pkg_lock_path.write_text(
        re.sub(
            r'("version":\s*")[^"]+(")',
            rf"\g<1>{version}\g<2>",
            pkg_lock_path.read_text(encoding="utf8"),
            count=2,
        ),
        encoding="utf8",
    )

    tauri_conf = Path("src-tauri/tauri.conf.json")
    tauri_conf.write_text(
        tauri_conf.read_text(encoding="utf8").replace(f'"{old}"', f'"{version}"', 1),
        encoding="utf8",
    )

    cargo_toml = Path("Cargo.toml")
    cargo_toml.write_text(
        cargo_toml.read_text(encoding="utf8").replace(
            f'version = "{old}"', f'version = "{version}"', 1
        ),
        encoding="utf8",
    )

    lock = Path("Cargo.lock")
    lock_text = lock.read_text(encoding="utf8")
    for crate in ("clean-app", "clean-core", "scanner", "platform", "jobs"):
        key = f'name = "{crate}"\nversion = '
        lock_text = lock_text.replace(key + f'"{old}"', key + f'"{version}"', 1)
    lock.write_text(lock_text, encoding="utf8")


def package(version):
    release = Path("target") / env["TARGET"] / "release"
    cpu = env["CPU"]
    base = f"MaiClean_{version}_{cpu}"
    out.mkdir(exist_ok=True)
    if cpu in ("x86", "x64"):
        data = (release / "clean-app.exe").read_bytes()
        offset = struct.unpack_from("<I", data, 60)[0]
        if struct.unpack_from("<4sH", data, offset) != (b"PE\0\0", 332 if cpu == "x86" else 34404):
            raise ValueError("Wrong Windows architecture")

        nsis_files = sorted((release / "bundle/nsis").glob("*.exe"))
        msi_files = sorted((release / "bundle/msi").glob("*.msi"))
        if len(nsis_files) != 1 or len(msi_files) != 1:
            raise ValueError(f"Expected 1 NSIS and 1 MSI installer, got {nsis_files}, {msi_files}")
        shutil.copyfile(nsis_files[0], out / f"{base}-setup.exe")
        shutil.copyfile(msi_files[0], out / f"{base}_en-US.msi")
        return

    def run(*args, **kw):
        subprocess.run(args, check=True, **kw)

    app = Path("stage/Mai Clean.app")
    if app.parent.exists():
        shutil.rmtree(app.parent)
    app.parent.mkdir(parents=True, exist_ok=True)
    run("ditto", release / "bundle/macos/Mai Clean.app", app)
    (app.parent / "Applications").symlink_to("/Applications")
    run("codesign", "--force", "--deep", "-s", "-", "--timestamp=none", app)
    run(
        "tar",
        "-czf",
        out / f"{base}.app.tar.gz",
        "-C",
        "stage",
        "Mai Clean.app",
        env=dict(env, COPYFILE_DISABLE="1"),
    )
    dmg = out / f"{base}.dmg"
    run(
        "hdiutil",
        "create",
        "-fs",
        "HFS+",
        "-volname",
        "Mai Clean",
        "-srcfolder",
        "stage",
        "-format",
        "UDZO",
        dmg,
    )
    mount = Path("mounted").resolve()
    mount.mkdir(exist_ok=True)
    run("hdiutil", "attach", "-readonly", "-nobrowse", "-mountpoint", mount, dmg)
    try:
        installed = mount / "Mai Clean.app"
        run("codesign", "--verify", "--deep", "--strict", installed)
        run(
            "lipo",
            installed / "Contents/MacOS/clean-app",
            "-verify_arch",
            "arm64" if cpu == "arm64" else "x86_64",
        )
    finally:
        run("hdiutil", "detach", mount)


def publish(version):
    files = sorted(out.glob("MaiClean_" + version + "_*"))
    if len(files) != 8:
        raise ValueError(f"Expected eight artifacts, found {[f.name for f in files]}")
    with zipfile.ZipFile("release.zip", "w", zipfile.ZIP_STORED) as archive:
        for path in files:
            archive.write(path, path.name)
    body = Path("release.zip").read_bytes()
    audience = "maiclean-" + hashlib.sha256(body).hexdigest()
    for attempt in range(4):
        try:
            head = get(
                "https://api.github.com/repos/" + env["GITHUB_REPOSITORY"] + "/commits/main",
                env["GH_TOKEN"],
            )
            if head["sha"] != env["GITHUB_SHA"]:
                print("Superseded by a newer main commit")
                return
            url = env["ACTIONS_ID_TOKEN_REQUEST_URL"]
            token = get(
                url + ("&" if "?" in url else "?") + "audience=" + audience,
                env["ACTIONS_ID_TOKEN_REQUEST_TOKEN"],
            )["value"]
            print("::add-mask::" + token, flush=True)
            req = http.Request(
                origin + "/api/releases/maiclean",
                data=body,
                headers={
                    "Authorization": "Bearer " + token,
                    "Content-Type": "application/zip",
                },
            )
            with http.urlopen(req, timeout=180) as response:
                print(response.read().decode())
            live = get(origin + "/updates/maiclean/latest.json")
            if live["version"] != version or live["commit"] != env["GITHUB_SHA"]:
                raise ValueError("Unexpected public release")
            print("Published", version)
            return
        except (OSError, ValueError):
            if attempt == 3:
                raise
            time.sleep(10 * (attempt + 1))


if __name__ == "__main__":
    command = sys.argv[1]
    if command == "next":
        current = get(origin + "/updates/maiclean/latest.json")["version"]
        major, minor, patch = map(int, current.split("."))
        print(f"version={major}.{minor}.{patch + 1}")
    else:
        {"stamp": stamp, "package": package, "publish": publish}[command](env["VERSION"])
