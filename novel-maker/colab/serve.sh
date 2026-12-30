#!/usr/bin/env bash
# Interactive Dev Container launcher. Never reuse or stop another user's session.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ ! -e /.dockerenv || ! -x /opt/colab/bin/colab ]]; then
  echo '小説メーカーの Dev Container 内で実行してください。' >&2
  exit 1
fi
python - <<'PY'
import socket
with socket.socket() as s:
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        s.bind(("127.0.0.1",8765))
    except OSError:
        raise SystemExit("8765番ポートが使用中です。先に wiki.py を停止してください。")
PY
umask 077
export CLOUDSDK_CONFIG="$HOME/.config/novel-gcloud"
mkdir -p "$CLOUDSDK_CONFIG"
export GOOGLE_APPLICATION_CREDENTIALS="$CLOUDSDK_CONFIG/application_default_credentials.json"
if [[ ! -s "$GOOGLE_APPLICATION_CREDENTIALS" ]]; then
  if ! command -v gcloud >/dev/null; then
    # Google Cloud CLI lives in the container only, installed on first use.
    sudo install -d -m 0755 /etc/apt/keyrings
    if ! command -v gpg >/dev/null; then
      sudo apt-get update
      sudo apt-get install -y --no-install-recommends gnupg
    fi
    curl -fsSL https://packages.cloud.google.com/apt/doc/apt-key.gpg | sudo gpg --batch --yes --dearmor -o /etc/apt/keyrings/novel-cloud.gpg
    sudo chmod 644 /etc/apt/keyrings/novel-cloud.gpg
    echo 'deb [signed-by=/etc/apt/keyrings/novel-cloud.gpg] https://packages.cloud.google.com/apt cloud-sdk main' | sudo tee /etc/apt/sources.list.d/novel-cloud.list >/dev/null
    sudo apt-get update
    sudo apt-get install -y --no-install-recommends google-cloud-cli
  fi
  env -u GOOGLE_APPLICATION_CREDENTIALS gcloud auth application-default login \
    --no-launch-browser --disable-quota-project \
    --scopes=openid,https://www.googleapis.com/auth/cloud-platform,https://www.googleapis.com/auth/userinfo.email,https://www.googleapis.com/auth/colaboratory
fi
session="novel-$(python -c 'import secrets; print(secrets.token_hex(5))')"
echo "Colab session: $session"
colab --auth=adc new -s "$session" --gpu T4
cleanup() {
  colab --auth=adc stop -s "$session" || echo "停止を確認してください: colab --auth=adc stop -s $session" >&2
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
echo 'import torch; assert torch.cuda.is_available(); print(torch.cuda.get_device_name())' | colab --auth=adc exec -s "$session" --timeout 120
python wiki.py --serve --writer gemma --colab-auth adc --colab-session "$session"
