#!/usr/bin/env bash
set -euo pipefail

if [[ "$(fc-match -f '%{family}' 'Noto Sans CJK JP')" != *"Noto Sans CJK JP"* ]]; then
  sources="$(mktemp --suffix=.list)"
  trap 'rm -f "$sources"' EXIT
  chmod 644 "$sources"
  apt_source=(-o "Dir::Etc::sourcelist=$sources" -o Dir::Etc::sourceparts=- -o Acquire::Languages=none -o Acquire::Retries=1 -o Acquire::https::Timeout=20)
  # Preserve Ubuntu signature verification when switching endpoints.
  for archive in https://archive.ubuntu.com/ubuntu https://azure.archive.ubuntu.com/ubuntu; do
    printf '%s\n' "deb [signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] $archive noble main universe" > "$sources"
    if sudo timeout 130s apt-get "${apt_source[@]}" -o APT::Update::Error-Mode=any update &&
       sudo timeout 110s apt-get "${apt_source[@]}" install -y fonts-noto-cjk; then
      break
    fi
  done
fi
[[ "$(fc-match -f '%{family}' 'Noto Sans CJK JP')" == *"Noto Sans CJK JP"* ]]
