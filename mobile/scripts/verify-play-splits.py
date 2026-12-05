#!/usr/bin/env python3
"""Verify ephemeral Android 36 x86_64 splits; never print tool/raw bundle output."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import runpy
import subprocess
import sys
from zipfile import ZipFile

PAGE_CHECK = runpy.run_path(str(Path(__file__).with_name("verify-android-page-size.py")))
PACKAGE = "co.za.nowww.app"

def inspect_archive(archive):
    names = set()
    aligned = []
    for entry in archive.infolist():
        if entry.filename in names:
            raise ValueError("Duplicate APK entry.")
        names.add(entry.filename)
        if entry.filename.startswith("lib/") and entry.filename.endswith(".so"):
            if not re.fullmatch(r"lib/x86_64/[^/]+\.so", entry.filename):
                raise ValueError("Unexpected native ABI in x86_64 device split set.")
            aligned.append(PAGE_CHECK["elf_load_alignment"](archive.read(entry), 62))
    return aligned

def prove_splits(folder, tools, pin, invoke):
    splits = sorted(folder.glob("*.apk"))
    if len(splits) < 2:
        raise ValueError("Device selection did not produce a split APK set.")
    if not re.fullmatch(r"[a-f0-9]{64}", pin):
        raise ValueError("Synthetic certificate fingerprint invalid.")
    all_alignments = []
    bases = 0
    for apk in splits:
        apk = str(apk)
        invokesigner = invoke(tools / "apksigner", "verify", "--print-certs", apk)
        digests = re.findall(r"^Signer #[0-9]+ certificate SHA-256 digest: ([0-9a-f]+)$",
                             invokesigner, re.M | re.I)
        if [d.lower() for d in digests] != [pin]:
            raise ValueError("Split not signed exclusively by the disposable test certificate.")
        invoke(tools / "zipalign", "-c", "-P", "16", "4", apk)
        manifest = invoke(tools / "aapt", "dump", "badging", apk)
        info = re.search(r"^package: name='([^']+)'[^\n]*", manifest, re.M)
        if not info or info[1] != PACKAGE:
            raise ValueError("Unexpected split package.")
        if not re.search(r"\bsplit='[^']+'", info[0]):
            bases += 1
        with ZipFile(apk) as archive:
            all_alignments.extend(inspect_archive(archive))
    if bases != 1 or not all_alignments:
        raise ValueError("Expected exactly one base APK and x86_64 native library evidence.")
    return len(splits), len(all_alignments), min(all_alignments)

def run(tool, *args):
    return subprocess.run([str(tool), *args], timeout=120, check=True,
                          capture_output=True, text=True).stdout

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("aab", "splits", "tools", "certificate"):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    try:
        pin = hashlib.sha256(args.certificate.read_bytes()).hexdigest()
        splits, libraries, alignment = prove_splits(args.splits, args.tools, pin, run)
        with args.aab.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        print(json.dumps({
            "unsignedAabSha256": digest, "sdkVersion": 36, "abi": "x86_64", "densityDpi": 420,
            "splitCount": splits, "x86_64NativeLibraryCount": libraries,
            "minElfLoadAlignmentBytes": alignment, "splitZipAlignment16KiBVerified": True,
            "testCertificateVerified": True, "installed": False, "deviceVerified": False,
            "playConsoleAccepted": False,
        }))
    except ValueError as error:
        # Only intentionally authored checks are reported; tool stderr is never forwarded.
        sys.exit(f"Static split evidence blocked: {error}")
    except Exception:
        sys.exit("Static split evidence blocked: a local tool or expected file was unavailable.")

if __name__ == "__main__":
    main()
