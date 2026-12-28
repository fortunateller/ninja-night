"""Build one Windows x64 executable containing the production game and its runtime."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import urllib.request
from zipfile import ZIP_DEFLATED, ZipFile

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
BUILD = ROOT / "dist" / "windows"
RELEASE = ROOT / "release"
COMPILER = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"


def node_runtime():
    executable, version, arch = json.loads(subprocess.check_output(
        ["node", "-p", "JSON.stringify([process.execPath,process.versions.node,process.arch])"]
    ))
    if arch != "x64" or not version.startswith("24."):
        raise SystemExit("Use Windows x64 Node.js 24 LTS for this build.")
    license_file = BUILD / f"node-{version}-LICENSE.txt"
    if not license_file.exists():
        url = f"https://raw.githubusercontent.com/nodejs/node/v{version}/LICENSE"
        with urllib.request.urlopen(url, timeout=30) as response:
            license_file.write_bytes(response.read())
    if license_file.stat().st_size < 10000:
        raise ValueError("Invalid Node.js license file")
    return Path(executable), license_file


def dependencies(archive):
    packages = json.loads((ROOT / "package-lock.json").read_text(encoding="utf-8"))["packages"]
    for name, package in sorted(packages.items()):
        if not name.startswith("node_modules/") or package.get("dev") or package.get("link"):
            continue
        folder = ROOT / name
        if not (folder / "package.json").is_file():
            raise FileNotFoundError(folder)
        for file in sorted(folder.rglob("*")):
            relative = file.relative_to(folder)
            if not file.is_file() or "node_modules" in relative.parts:
                continue
            if file.name.lower().startswith(("license", "licence", "copying", "notice")):
                archive.write(file, file.relative_to(ROOT).as_posix())
            elif not name.startswith("node_modules/@types/") and file.suffix in (".js", ".mjs", ".cjs", ".json", ".node"):
                archive.write(file, file.relative_to(ROOT).as_posix())
    # The published abstract-logging package links to the author's MIT license in its README.
    license_text = (ROOT / "LICENSE").read_text(encoding="utf-8").replace(
        "Copyright (c) 2026 fortunateller", "Copyright (c) James Sumners"
    )
    archive.writestr("node_modules/abstract-logging/LICENSE", license_text)


def main():
    BUILD.mkdir(parents=True, exist_ok=True)
    RELEASE.mkdir(exist_ok=True)
    node, license_file = node_runtime()
    payload = BUILD / "runtime.zip"
    with ZipFile(payload, "w", ZIP_DEFLATED, compresslevel=6) as archive:
        archive.write(node, "node.exe")
        archive.write(license_file, "licenses/Node.js.txt")
        archive.write(ROOT / "LICENSE", "licenses/NinjaNight.txt")
        archive.write(ROOT / "dist/server.mjs", "dist/server.mjs")
        for file in sorted((ROOT / "apps/web/dist").rglob("*")):
            if file.is_file():
                archive.write(file, file.relative_to(ROOT).as_posix())
        dependencies(archive)
    digest = hashlib.sha256(payload.read_bytes()).hexdigest()
    (BUILD / "Payload.cs").write_text(
        f'internal static class Payload {{ internal const string Id = "{digest}"; }}', encoding="ascii"
    )
    icon = BUILD / "NinjaNight.ico"
    with Image.open(ROOT / "assets/art/honor-0.png") as image:
        image.save(icon, sizes=[(16, 16), (32, 32), (48, 48), (96, 96)])
    output = RELEASE / "NinjaNight.exe"
    subprocess.run([
        str(COMPILER), "/nologo", "/target:winexe", "/platform:x64", "/optimize+",
        "/codepage:65001", "/reference:System.IO.Compression.dll",
        "/reference:System.IO.Compression.FileSystem.dll", "/reference:System.Drawing.dll",
        "/reference:System.Windows.Forms.dll", f"/win32icon:{icon}",
        f"/resource:{payload},NinjaNight.runtime.zip", f"/out:{output}",
        str(ROOT / "scripts/windows/Launcher.cs"), str(BUILD / "Payload.cs"),
    ], check=True)
    print(output, output.stat().st_size, "bytes")
    print("SHA-256", hashlib.sha256(output.read_bytes()).hexdigest())


if __name__ == "__main__":
    main()
