# DealGoLegend

赌狗传奇。

A two-player real-time browser game inspired by the classic briefcase deal format. It uses original naming and UI assets, and does not include official show logos, music, characters, or protected media.

## Quick Start

Requirements:

- Node.js 22+
- pnpm 9+ or Corepack

Check your computer:

```bash
node -v
corepack --version
pnpm -v
```

Expected:

- `node -v` should print `v22.x` or newer.
- `corepack --version` should print a version number.
- `pnpm -v` should print `9.x` or newer. If this command is missing, use Corepack below.

Install or enable missing tools:

```bash
# If Node.js is missing, install Node.js 22 LTS from:
# https://nodejs.org/

# Then enable pnpm through Corepack:
corepack enable
corepack prepare pnpm@9.15.4 --activate

# Check again:
node -v
pnpm -v
```

Run locally:

```bash
corepack enable
corepack pnpm install
corepack pnpm dev
```

Open:

- Web app: http://localhost:3000
- Server health check: http://localhost:4000/health

To play, open `http://localhost:3000` in two different browsers or one normal window plus one private window.

## Play Over Tailscale

Use this when two players are not on the same LAN. The host computer runs the game server, and the other player connects through the host's Tailscale IP.

Host setup:

1. Install Tailscale: https://tailscale.com/download
2. Log in to Tailscale.
3. Invite the other player to your Tailnet from the Tailscale admin console.
4. Find the host's Tailscale IP:

```bash
tailscale ip -4
```

Example result:

```text
100.101.102.103
```

5. Start the game using that IP:

```powershell
$env:NEXT_PUBLIC_SOCKET_URL="http://100.101.102.103:4000"
$env:WEB_ORIGIN="http://100.101.102.103:3000"
corepack pnpm dev
```

Replace `100.101.102.103` with the host's actual Tailscale IP.

Other player setup:

1. Install Tailscale.
2. Accept the host's Tailnet invite.
3. Log in to Tailscale and make sure it says connected.
4. Open the host's web address:

```text
http://100.101.102.103:3000
```

Both players should use the same host URL, not their own `localhost`.

If the page does not load:

- Check that `corepack pnpm dev` is still running on the host computer.
- Check that both computers are connected in Tailscale.
- Try opening `http://100.101.102.103:4000/health` from the other player's browser.
- Allow Node.js through the host computer's firewall if Windows asks.

## Background Music

Put `.mp3` files in:

```text
apps/web/public/audio/
```

The app will automatically list those files and play them in a loop through the bottom-right music controller. MP3 files are ignored by Git by default, so only add music you have permission to redistribute if you plan to publish audio with the repository.

## How To Play

Single-player:

1. Create a room with `Single Player`.
2. Pick the computer banker difficulty and personality.
3. Ready up and start.
4. You play as the contestant; the computer banker automatically makes offers after each round.
5. Once per game, after an offer, you may enter a higher amount and ask the computer banker to accept it. If it refuses, the current offer is lost and play immediately continues.

Two-player:

1. Player A creates a room and shares the 6-character room code.
2. Player B joins with that room code.
3. Choose roles manually, or use random role assignment.
4. Both players click ready.
5. Start the game.
6. The contestant chooses a personal case.
7. The contestant opens cases each round.
8. The banker submits an offer.
9. Once per game, the contestant may enter a higher amount and request a negotiation.
10. If the banker accepts, the requested amount becomes the current offer. If the banker refuses, the current offer is lost and the contestant must continue opening cases.
11. The contestant chooses Deal or No Deal after any accepted or unnegotiated offer.
12. The game ends when the contestant accepts an offer or rejects the final offer and keeps the personal case value.
13. After a round ends, both players can ready for a rematch. Once both are ready, roles alternate: the previous contestant becomes banker, the previous banker becomes contestant, and a new round starts automatically.

Scoring:

- Contestant score for a round: `banker offer - personal case value`
- Banker score for a round: `personal case value - banker offer`
- The game records each round's roles, ending type, offer, personal case value, round score difference, and total score difference.
- When creating a room, you can set an optional ending score difference. If the total score difference reaches that threshold, the series ends and the leading player wins.

## Useful Commands

```bash
corepack pnpm dev
corepack pnpm test
corepack pnpm lint
corepack pnpm typecheck
corepack pnpm build
corepack pnpm simulate:banker
```

If `pnpm` is installed globally, the same commands also work without `corepack`:

```bash
pnpm install
pnpm dev
```

## Default Ports

- Frontend: `http://localhost:3000`
- Backend: `http://localhost:4000`

Environment variables are optional for local development. See `.env.example`:

```bash
SERVER_PORT=4000
WEB_ORIGIN=http://localhost:3000
NEXT_PUBLIC_SOCKET_URL=http://localhost:4000
```

## What Is Implemented

- Real-time two-player rooms with Socket.IO
- Manual or random role assignment
- Ready flow and game start
- Contestant-only personal case selection
- Contestant-only case opening
- Banker-only offer submission
- Computer banker offers in single-player mode
- Deal / No Deal decisions
- Full game settlement and case reveal
- Rematch with automatic role alternation between rounds
- Refresh/reconnect using a local player token
- Server-authoritative hidden case values
- Structured shared Socket event names and Zod validation
- Game-core unit tests and server Socket integration tests
- Banker simulation script for offer stability checks

## Project Structure

```text
apps/
  web/        Next.js frontend
  server/     Express + Socket.IO backend
packages/
  shared/     Shared types, event names, and Zod schemas
  game-core/  Pure TypeScript game rules and state machine
```

## Game Rules And Configuration

Default prize values, round sizes, currency, room expiration, and reconnect grace period are defined in:

```text
packages/game-core/src/config.ts
```

Money is stored as integer cents. For example, `$1,000.00` is stored as `100000`.

## Deployment Notes

The MVP uses in-memory room storage, so it is suitable for one server instance only. A production multi-instance deployment needs Redis or another shared store for room state and idempotency keys.

Redis integration is intentionally left as a placeholder in:

```text
apps/server/src/room-store.ts
```

## Known Limits

- No full animation pass yet.
- Redis storage is reserved but not implemented.
- Playwright end-to-end tests are not included yet.
- No spectator mode, account system, or leaderboard.
- In-memory rooms are lost when the server restarts.
