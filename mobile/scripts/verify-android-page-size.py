#!/usr/bin/env python3
"""Check a universal Android APK's static 16 KiB zip and native alignment."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import struct
import subprocess
import sys
from zipfile import ZipFile, BadZipFile

PAGE = 16 * 1024
ABIS = {"arm64-v8a": 183, "x86_64": 62}

def elf_load_alignment(data, machine):
    if len(data) < 64 or data[:7] != b"\x7fELF\x02\x01\x01":
        raise ValueError("Not little-endian ELF64.")
    if struct.unpack_from("<H", data, 18)[0] != machine:
        raise ValueError("ELF machine does not match its APK ABI.")
    phoff = struct.unpack_from("<Q", data, 32)[0]
    entsize, count = struct.unpack_from("<HH", data, 54)
    if not (phoff >= 64 and entsize >= 56 and count and phoff + entsize * count <= len(data)):
        raise ValueError("Invalid ELF program header table.")
    alignments = []
    for index in range(count):
        entry = phoff + index * entsize
        if struct.unpack_from("<I", data, entry)[0] != 1:
            continue  # only ELF PT_LOAD segments are mapped directly
        offset, address = struct.unpack_from("<QQ", data, entry + 8)
        alignment = struct.unpack_from("<Q", data, entry + 48)[0]
        if alignment < PAGE or (alignment & (alignment - 1)) or offset % PAGE != address % PAGE:
            raise ValueError("ELF load segment is incompatible with 16 KiB pages.")
        alignments.append(alignment)
    if not alignments:
        raise ValueError("ELF has no loadable segments.")
    return min(alignments)

def verify_apk(apk, tools_dir, pilot, customer_only=False):
    # Resolve trusted SDK tools under an owner-supplied build-tools directory.
    def tool(name, *args):
        return subprocess.run([str(tools_dir / name), *args], check=True, timeout=120,
                              capture_output=True, text=True).stdout
    tool("zipalign", "-c", "-P", "16", "4", str(apk))
    badging = tool("aapt", "dump", "badging", str(apk))
    package = "co.za.nowww.app.pilot" if pilot else "co.za.nowww.app"
    if re.search(r"^package: name='([^']+)'", badging, re.MULTILINE).group(1) != package:
        raise ValueError("APK package does not match the selected release mode.")
    permissions = tool("aapt", "dump", "permissions", str(apk))
    background_location = "android.permission.ACCESS_BACKGROUND_LOCATION" in permissions
    if customer_only and background_location:
        raise ValueError("Customer-only APK declares Android background location.")
    counts = Counter()
    alignment = {}
    with ZipFile(apk) as archive:
        names = set()
        for item in archive.infolist():
            if item.filename in names:
                raise ValueError("APK has duplicate archive entries.")
            names.add(item.filename)
            match = re.fullmatch(r"lib/([^/]+)/[^/]+\.so", item.filename)
            if not match or match.group(1) not in ABIS:
                continue
            abi = match.group(1)
            try:
                minimum = elf_load_alignment(archive.read(item), ABIS[abi])
            except ValueError as failure:
                raise ValueError(f"{item.filename}: {failure}") from None
            counts[abi] += 1
            alignment[abi] = min(alignment.get(abi, minimum), minimum)
    if not counts.get("arm64-v8a"):
        raise ValueError("No arm64 native libraries; supply the universal APK, not a base or ABI split.")
    with apk.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    return {
        "packageId": package, "sha256": digest, "pilotOnly": pilot,
        "nativeLibraryCounts": dict(counts), "minElfLoadAlignmentBytes": alignment,
        "zipAlignment16KiBVerified": True,
        "declaresBackgroundLocation": background_location,
        "runtime16KiBVerified": False, "playConsoleAccepted": False,
    }

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk", type=Path)
    parser.add_argument("sdk_build_tools", type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--pilot", action="store_true", help="permit only the internal .pilot package")
    mode.add_argument("--customer-only", action="store_true", help="block Android background location")
    args = parser.parse_args()
    try:
        print(json.dumps(verify_apk(args.apk.resolve(), args.sdk_build_tools.resolve(), args.pilot, args.customer_only), indent=2))
    except (OSError, subprocess.SubprocessError, AttributeError, BadZipFile):
        sys.exit("Static check blocked: check APK and the trusted Android build-tools, including zipalign -P 16.")
    except ValueError as error:
        sys.exit(f"Static check blocked: {error}")
