import os

import uvicorn


def main() -> None:
    uvicorn.run(
        "razorflow_ml.app:app",
        host=os.environ.get("HOST", "127.0.0.1"),
        port=int(os.environ.get("PORT", "8020")),
        proxy_headers=True,
    )


if __name__ == "__main__":
    main()
