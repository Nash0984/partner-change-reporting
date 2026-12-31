# Narrated demo videos

Three narrated, captioned videos: `agency` (benefit agencies), `partner` (community partners) and `investor`. They are separate from the three silent walkthroughs in the parent folder.

Every screen shows made-up data from a local database that the script **drops and recreates**. It accepts only a database named `demo_video` on this computer, so it cannot touch a hosted one. The JAWN suffix is switched off during recording, because an administrator can turn it off.

## Needs

- Node 26 and pnpm, with `pnpm install` and `pnpm run build` done
- A local PostgreSQL superuser, and `psql`
- Chromium with Playwright (`PW_PATH` points at the package when it is not installed here)
- `ffmpeg` with libass
- The [Kokoro voice](https://github.com/thewh1teagle/kokoro-onnx): a Python environment at `$KOKORO_DIR/.tts-venv` with `kokoro-onnx`, and `kokoro-v1.0.onnx` and `voices-v1.0.bin` in `$KOKORO_DIR/models`
- Free ports 8080 and 8081

## Record

```
DEMO_DATABASE_URL=postgres://USER:PASSWORD@127.0.0.1:5432/demo_video docs/videos/demo/run.sh
```

Name one or more videos to record only those, for example `run.sh partner`. Videos and title images are written to `docs/videos/out/demo/videos`, which Git ignores.

The narration and the steps are in `record.mjs`. A changed page label or test id stops the recording and saves a screenshot in `docs/videos/out/demo/work`.
