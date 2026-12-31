#!/usr/bin/env bash
# Installs the newest Blood release into ~/.blood, for the daily "Newest Blood" workflow.
#
# ci/install-blood.sh installs the version that workspace.blood pins and checks it against a
# hash recorded in this repository. This script cannot do that: the newest release is not
# known in advance. It checks the archive against the SHA256SUMS.txt of the same release,
# which catches a damaged download and nothing more. So it is used only by a workflow that
# can read this repository and has no secrets, and never to build anything that is published.
#
# Prints the version found and the version pinned. In GitHub Actions it also sets the step
# outputs `version`, `pinned` and `newer` (true when the newest release is not the pin).
set -euo pipefail
cd "$(dirname "$0")/.."

pinned=$(sed -n 's/^ *toolchain: *"\([0-9][0-9.]*\)".*/\1/p' workspace.blood)
[ -n "$pinned" ] || { echo "no toolchain pin found in workspace.blood" >&2; exit 1; }

releases=https://api.github.com/repos/anomalyco/blood/releases/latest
if [ -n "${GH_TOKEN:-}" ]; then
    tag=$(curl -fsSL --retry 3 -H "Authorization: Bearer $GH_TOKEN" "$releases" | sed -n 's/^ *"tag_name": *"\(v[0-9][0-9.]*\)".*/\1/p' | head -n 1)
else
    tag=$(curl -fsSL --retry 3 "$releases" | sed -n 's/^ *"tag_name": *"\(v[0-9][0-9.]*\)".*/\1/p' | head -n 1)
fi
[ -n "$tag" ] || { echo "could not read the newest release of anomalyco/blood" >&2; exit 1; }
version=${tag#v}

case "$(uname -sm)" in
    "Linux x86_64") platform=linux-x86_64 ;;
    "Linux aarch64" | "Linux arm64") platform=linux-arm64 ;;
    "Darwin arm64") platform=macos-arm64 ;;
    *) echo "no Blood release for $(uname -sm)" >&2; exit 1 ;;
esac

archive="blood-$version-$platform.tar.gz"
root="${BLOOD_ROOT:-$HOME/.blood}"
target="$root/toolchains/v$version"
base="https://github.com/anomalyco/blood/releases/download/$tag"

if [ -x "$target/blood" ]; then
    echo "Blood $version is already installed in $target"
else
    tmp=$(mktemp -d)
    trap 'rm -rf "$tmp"' EXIT
    curl -fsSL --retry 3 -o "$tmp/$archive" "$base/$archive"
    curl -fsSL --retry 3 -o "$tmp/SHA256SUMS.txt" "$base/SHA256SUMS.txt"
    expected=$(awk -v f="$archive" '$2 == f { print $1 }' "$tmp/SHA256SUMS.txt")
    [ -n "$expected" ] || { echo "no hash for $archive in the release's SHA256SUMS.txt" >&2; exit 1; }
    if command -v sha256sum >/dev/null 2>&1; then
        actual=$(sha256sum "$tmp/$archive" | awk '{ print $1 }')
    else
        actual=$(shasum -a 256 "$tmp/$archive" | awk '{ print $1 }')
    fi
    [ "$actual" = "$expected" ] || { echo "hash mismatch for $archive: got $actual" >&2; exit 1; }

    mkdir -p "$tmp/payload"
    tar -xzf "$tmp/$archive" -C "$tmp/payload"
    # The compiler sits at the top of the archive or one directory down.
    binary=$(find "$tmp/payload" -maxdepth 2 -type f -name blood | head -n 1)
    [ -n "$binary" ] || { echo "no blood binary in $archive" >&2; exit 1; }
    mkdir -p "$root/toolchains"
    rm -rf "$target"
    mv "$(dirname "$binary")" "$target"
    chmod +x "$target/blood"
    chmod -R go-w "$target"
fi

mkdir -p "$root/bin"
ln -sfn "toolchains/v$version" "$root/default"
ln -sfn ../default/blood "$root/bin/blood"
"$root/bin/blood" --version

newer=true
[ "$version" = "$pinned" ] && newer=false
echo "newest release: $version; pinned in workspace.blood: $pinned; newer than the pin: $newer"
if [ -n "${GITHUB_OUTPUT:-}" ]; then
    {
        echo "version=$version"
        echo "pinned=$pinned"
        echo "newer=$newer"
    } >> "$GITHUB_OUTPUT"
fi
