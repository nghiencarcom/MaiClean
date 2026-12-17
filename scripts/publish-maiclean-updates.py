"""Sign Mai Clean release artifacts and publish latest.json for https://login.maivideo.top/updates/maiclean/."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

root = Path(__file__).resolve().parents[1]
config = json.loads((root / "src-tauri/tauri.conf.json").read_text(encoding="utf-8"))
version = config["version"]
key = Path.home() / ".tauri/maiclean.key"
pub = Path(str(key) + ".pub").read_text(encoding="utf-8").strip()

if pub != config["plugins"]["updater"]["pubkey"]:
    raise SystemExit("ERROR: ~/.tauri/maiclean.key.pub does not match src-tauri/tauri.conf.json pubkey")

releases_dir = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else root / "releases"
dest = Path(
    sys.argv[2]
    if len(sys.argv) > 2
    else "/Users/mdd/Desktop/AntiBrowser/sync-server/team-data/updates/maiclean"
).resolve()
dest.mkdir(parents=True, exist_ok=True)

mac_tar = releases_dir / f"MaiClean_{version}_universal.app.tar.gz"
win_exe = releases_dir / f"MaiClean_{version}_x64-setup.exe"

artifacts = {}
if mac_tar.exists():
    artifacts["darwin-aarch64"] = mac_tar
    artifacts["darwin-x86_64"] = mac_tar
if win_exe.exists():
    artifacts["windows-x86_64"] = win_exe

if not artifacts:
    raise SystemExit(f"ERROR: No updater artifacts found in {releases_dir}")

platforms = {}
signed_sigs = {}
for target, src_path in artifacts.items():
    dest_file = dest / src_path.name
    if str(src_path) not in signed_sigs:
        shutil.copyfile(src_path, dest_file)
        subprocess.run(
            [
                str(root / "node_modules/.bin/tauri"),
                "signer",
                "sign",
                "-f",
                str(key),
                "-p",
                "",
                "--app-version",
                version,
                str(dest_file),
            ],
            check=True,
            stdin=subprocess.DEVNULL,
        )
        sig_file = Path(str(dest_file) + ".sig")
        signed_sigs[str(src_path)] = sig_file.read_text(encoding="utf-8").strip()
        sig_file.unlink(missing_ok=True)

    platforms[target] = {
        "signature": signed_sigs[str(src_path)],
        "url": f"https://login.maivideo.top/updates/maiclean/{src_path.name}",
    }

manifest = {
    "version": version,
    "notes": f"Mai Clean v{version}",
    "platforms": platforms,
}
manifest_tmp = dest / "latest.json.tmp"
manifest_tmp.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
os.replace(manifest_tmp, dest / "latest.json")
print(f"Published Mai Clean {version} updater manifest to {dest / 'latest.json'}")
