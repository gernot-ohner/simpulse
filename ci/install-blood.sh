#!/usr/bin/env bash
# Installs the Blood toolchain that workspace.blood pins, into ~/.blood, for CI.
#
# The archive comes from the GitHub release of anomalyco/blood and must match a hash
# recorded in ci/blood-toolchain.sha256, so a changed or substituted archive fails the build.
# The hash is checked on every run before unpacking, also when the archive is already in
# the store below, and the toolchain is always unpacked afresh. CI restores no cache for
# this: a cache is shared by every workflow of the repository and a restored entry can
# write any file, this script included.
# The layout is the one Blood's own installer creates:
#   ~/.blood/toolchains/v<version>/   the unpacked archive
#   ~/.blood/default                  -> toolchains/v<version>
#   ~/.blood/bin/blood                -> ../default/blood
set -euo pipefail
cd "$(dirname "$0")/.."

version=$(sed -n 's/^ *toolchain: *"\([0-9][0-9.]*\)".*/\1/p' workspace.blood)
[ -n "$version" ] || { echo "no toolchain pin found in workspace.blood" >&2; exit 1; }

case "$(uname -sm)" in
    "Linux x86_64") platform=linux-x86_64 ;;
    "Linux aarch64" | "Linux arm64") platform=linux-arm64 ;;
    "Darwin arm64") platform=macos-arm64 ;;
    *) echo "no Blood release for $(uname -sm)" >&2; exit 1 ;;
esac

archive="blood-$version-$platform.tar.gz"
root="$HOME/.blood"
target="$root/toolchains/v$version"

expected=$(awk -v f="$archive" '$2 == f { print $1 }' ci/blood-toolchain.sha256)
[ -n "$expected" ] || { echo "no hash for $archive in ci/blood-toolchain.sha256" >&2; exit 1; }

sha256_of() {
    if command -v sha256sum >/dev/null 2>&1; then
        sha256sum "$1" | awk '{ print $1 }'
    else
        shasum -a 256 "$1" | awk '{ print $1 }'
    fi
}

store="${BLOOD_ARCHIVES:-$HOME/.cache/blood-archives}"
mkdir -p "$store"
if [ -f "$store/$archive" ] && [ "$(sha256_of "$store/$archive")" != "$expected" ]; then
    echo "the stored $archive does not match its recorded hash; fetching it again" >&2
    rm -f "$store/$archive"
fi
if [ ! -f "$store/$archive" ]; then
    curl -fsSL --retry 3 -o "$store/$archive.part" \
        "https://github.com/anomalyco/blood/releases/download/v$version/$archive"
    mv "$store/$archive.part" "$store/$archive"
fi
actual=$(sha256_of "$store/$archive")
[ "$actual" = "$expected" ] || { echo "hash mismatch for $archive: got $actual" >&2; exit 1; }

# Always unpacked afresh from the checked archive, over anything already there.
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/payload"
tar -xzf "$store/$archive" -C "$tmp/payload"
# The compiler sits at the top of the archive or one directory down.
binary=$(find "$tmp/payload" -maxdepth 2 -type f -name blood | head -n 1)
[ -n "$binary" ] || { echo "no blood binary in $archive" >&2; exit 1; }
mkdir -p "$root/toolchains"
if [ -e "$target" ]; then chmod -R u+w "$target"; rm -rf "$target"; fi
mv "$(dirname "$binary")" "$target"
chmod +x "$target/blood"
chmod -R go-w "$target"

mkdir -p "$root/bin"
ln -sfn "toolchains/v$version" "$root/default"
ln -sfn ../default/blood "$root/bin/blood"
"$root/bin/blood" --version
