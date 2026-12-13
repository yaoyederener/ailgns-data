FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    TZ=Asia/Shanghai

WORKDIR /app

RUN pip install --no-cache-dir eth-account==0.13.4 eth-abi==5.2.0 eth-utils==5.1.0

COPY chain_ops.py scout.py factory.py ./

CMD ["python", "-u", "factory.py"]
