FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 python3-pip python3-venv git openssh-client openssl ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*

RUN pip3 install --no-cache-dir --break-system-packages \
    google-auth google-api-python-client

WORKDIR /app
ENV PYTHONUNBUFFERED=1
ENTRYPOINT ["python3", "/workspaces/ailgns-data/tools/growth-os/orchestrator.py"]
CMD ["--daemon"]
