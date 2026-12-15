# GDillion v7 for Netlify

This is a game-only copy of GDillion v7. It includes 603 question categories, 60,052 level records, the five score zones, Past Runs, the Discord button and Demon Roulette. It has no payment or purchase features.

## Try the game locally

Use Node.js 22.13 or newer. In this folder, run the following commands.

```sh
npm ci
npm test
npm run build
npm run preview
```

Open [the local game](http://127.0.0.1:4184/) on the same computer. To try multiplayer, host a room and open the invite in a second tab. Use a different nickname for each player. Press Ctrl+C in the terminal to stop.

Local preview uses temporary standings and rooms, isolated from the live site. Your browser retains its personal run history. To repeat the Daily Run with a fresh player, use a separate browser profile. Opening the HTML file directly skips the multiplayer and standings services.

## Game rules

- Daily Run has seven questions and a maximum of 700 points. Only the first finish for a browser’s daily player ID counts in standings. Ties receive the same rank.
- Each Daily Run unlocks two extra starts that day. The browser stores the count. Once both are used, Past Runs and Demon Roulette stay open. The next Daily Run resets the allowance.
- Past Runs reuse the seven questions from the date you pick. Playing yesterday can repair your streak. Replays stay out of daily standings.
- Demon Roulette supports 2–6 players. The host chooses a listed or code-only room and starts the match. Nicknames are checked on the server. No automatic filter can catch every variation.
- Zone changes still occur at 60, 140, 230 and 340 points.

## Hosting and storage

The Netlify project publishes the generated `public` directory. The game also depends on two server functions, so the HTML alone cannot provide the full game.

| Game feature | Storage on Netlify |
| --- | --- |
| Daily standings | The existing `gdillion-daily-v1` site store in Netlify Blobs |
| Demon Roulette | A Netlify Database table for room state and turn numbers |
| Personal history, streak and extra starts | Local browser storage |

Netlify runs the included SQL migration for multiplayer. Hosting this version requires a credit-based plan for Netlify Database. Active database compute, bandwidth and game requests can consume hosting credits. The local preview runs independently of Netlify. See [Netlify’s database documentation](https://docs.netlify.com/build/data-and-storage/netlify-database/).

The source package contains no copies of live player records. A different Netlify project will have its own standings. Preview and production data use separate identifiers. Multiplayer rooms expire after two hours without updates, with expired rows cleaned up when another room is created.

The tests cover the date schedule, scoring, the two-start limit, streak repair, room invites, simultaneous answers, host changes, nickname checks and data isolation. They use local services and do not publish the game.
