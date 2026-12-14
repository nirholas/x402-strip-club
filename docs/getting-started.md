# Getting started

This gets the club running on your machine in demo mode, where tips are free and
no wallet is needed.

## Requirements

- Node.js 20 or newer (`node -v`)
- A browser with WebGL 2: any current Chrome, Edge, Firefox or Safari

## Install and run

```sh
git clone https://github.com/nirholas/three-ws-club.git
cd three-ws-club
npm install
npm run dev
```

Open <http://localhost:5173>. The development server runs the client and the API
together, in demo mode.

You start in an alley outside the club. Walk to the door (WASD or the arrow
keys, or the on-screen joystick on a phone), step up to the bouncer and enter.
Inside, pick a dancer, pick a routine and press **Tip**. The dancer walks out from
backstage and performs, and the tip shows up in the live feed and on the
leaderboard.

To skip the alley and the door, open <http://localhost:5173/?express>.

## Production build

```sh
npm run build    # builds the client into dist/
npm start        # serves dist/ and the API on http://localhost:8787
```

`npm start` runs the same server you would deploy. It reads its settings from
environment variables ([configuration](configuration.md)); with none set it runs
in demo mode with an in-memory store.

## Static demo

```sh
npm run build:static
```

This writes `dist-static/`, a version of the club with the API built into the
page. It runs on any static host, under any path, with simulated tips. Open it in
two tabs and a tip in one plays in the other.

## Next steps

- Take real payments on devnet: [tutorial 2](tutorials/02-accept-real-tips-on-devnet.md)
- Keep tips across restarts with Postgres: [deploy](deploy.md)
- Change the dancers and music: [tutorial 5](tutorials/05-customize-dancers-music-and-venue.md)
