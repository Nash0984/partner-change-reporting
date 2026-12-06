// Records one walkthrough of Partner change reporting. See README.md in this folder.
//   BASE_URL=https://partner-change-reporting.onrender.com node docs/videos/record.mjs partner
import { videos } from './beats.mjs';
import { record } from './engine.mjs';

const name = process.argv[2];
const video = videos[name];
if (!video) { console.error('Pick one of: ' + Object.keys(videos).join(', ')); process.exit(1); }
await record({
  name, video,
  base: process.env.BASE_URL || 'https://partner-change-reporting.onrender.com',
  out: process.env.OUT_DIR || new URL('./out/', import.meta.url).pathname,
  extraEnv: {
    user: process.env.DEMO_CASEWORKER_USER, pass: process.env.DEMO_CASEWORKER_PASS,
    adminUser: process.env.DEMO_ADMIN_USER, adminPass: process.env.DEMO_ADMIN_PASS,
    mUser: process.env.DEMO_MEDICAID_USER, mPass: process.env.DEMO_MEDICAID_PASS,
  },
});
