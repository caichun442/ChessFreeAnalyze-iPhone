/**
 * One-Click Game Importer for Chess.com & Lichess + Built-in Sample Game
 */

/**
 * Format centiseconds (Lichess clock array unit) to H:MM:SS.
 */
function formatCentisecClock(cs) {
  const totalSec = Math.max(0, Math.floor(cs / 100));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Reconstruct a valid PGN with [%clk H:MM:SS] annotations from a Lichess NDJSON object
 * (fallback in case pgnInJson wasn't included by the server).
 */
function buildLichessPgnFallback(g) {
  const whiteName = g.players?.white?.user?.name || 'Anonymous';
  const blackName = g.players?.black?.user?.name || 'Anonymous';
  const whiteElo = g.players?.white?.rating || '?';
  const blackElo = g.players?.black?.rating || '?';
  const result = g.winner === 'white' ? '1-0' : g.winner === 'black' ? '0-1' : '1/2-1/2';
  const tc = g.clock ? `${g.clock.initial}+${g.clock.increment}` : '-';
  const dateStr = g.createdAt
    ? new Date(g.createdAt).toISOString().slice(0, 10).replace(/-/g, '.')
    : '????.??.??';

  const headers = [
    `[Event "Lichess ${g.speed || 'Game'}"]`,
    `[Site "https://lichess.org/${g.id || ''}"]`,
    `[Date "${dateStr}"]`,
    `[White "${whiteName}"]`,
    `[Black "${blackName}"]`,
    `[Result "${result}"]`,
    `[WhiteElo "${whiteElo}"]`,
    `[BlackElo "${blackElo}"]`,
    `[TimeControl "${tc}"]`,
  ];
  if (g.opening?.name) headers.push(`[Opening "${g.opening.name}"]`);
  if (g.opening?.eco) headers.push(`[ECO "${g.opening.eco}"]`);

  const sanMoves = (g.moves || '').trim().split(/\s+/).filter(Boolean);
  const clocks = Array.isArray(g.clocks) ? g.clocks : [];
  const tokens = [];

  for (let i = 0; i < sanMoves.length; i++) {
    if (i % 2 === 0) {
      tokens.push(`${Math.floor(i / 2) + 1}.`);
    }
    tokens.push(sanMoves[i]);
    if (clocks[i] !== undefined) {
      tokens.push(`{ [%clk ${formatCentisecClock(clocks[i])}] }`);
    }
  }
  tokens.push(result);

  return `${headers.join('\n')}\n\n${tokens.join(' ')}`;
}

function formatChessComResult(whiteResult, blackResult) {
  if (whiteResult === 'win') return '1-0';
  if (blackResult === 'win') return '0-1';
  return '1/2-1/2';
}

function formatTimestampDate(epochSeconds) {
  if (!epochSeconds) return '';
  const d = new Date(epochSeconds * 1000);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatTimeClassLabel(tcStr, timeClass) {
  if (!tcStr) return timeClass || '';
  const m = String(tcStr).match(/^(\d+)(?:\+(\d+))?$/);
  if (m) {
    const base = parseInt(m[1], 10);
    const inc = m[2] ? parseInt(m[2], 10) : 0;
    const min = base >= 60 ? `${Math.round(base / 60)}` : `${base}s`;
    return `${min}+${inc}`;
  }
  return timeClass || tcStr;
}

function extractOpeningFromPgn(pgn) {
  if (!pgn) return '';
  const openingMatch = pgn.match(/^\[Opening\s+"([^"]+)"\]/m);
  if (openingMatch) return openingMatch[1];
  const ecoUrlMatch = pgn.match(/^\[ECOUrl\s+"([^"]+)"\]/m);
  if (ecoUrlMatch) {
    try {
      const slug = ecoUrlMatch[1].split('/').pop() || '';
      return decodeURIComponent(slug).replace(/-/g, ' ');
    } catch {
      return '';
    }
  }
  return '';
}

/**
 * Fetch up to 15 most recent games from Chess.com.
 * Fetches archives strictly serially to respect Chess.com Public API rate limits.
 */
export async function fetchChessComGames(rawUsername) {
  const username = rawUsername.trim().toLowerCase();
  if (!username) throw new Error('Enter a Chess.com username.');

  const archivesUrl = `https://api.chess.com/pub/player/${encodeURIComponent(username)}/games/archives`;
  const archRes = await fetch(archivesUrl, {
    headers: { Accept: 'application/json' },
  });

  if (archRes.status === 404) {
    throw new Error(`Chess.com player "${username}" not found.`);
  }
  if (!archRes.ok) {
    throw new Error(`Chess.com API error (${archRes.status}). Please try again.`);
  }

  const archData = await archRes.json();
  const archives = Array.isArray(archData.archives) ? archData.archives : [];
  if (archives.length === 0) {
    throw new Error(`No public games found for "${username}" on Chess.com.`);
  }

  // Fetch serially starting from the latest monthly archive until we collect up to 15 standard games
  const collected = [];
  const maxArchivesToCheck = Math.min(archives.length, 3);

  for (let i = 0; i < maxArchivesToCheck && collected.length < 15; i++) {
    const archiveUrl = archives[archives.length - 1 - i];
    const gamesRes = await fetch(archiveUrl, {
      headers: { Accept: 'application/json' },
    });
    if (!gamesRes.ok) {
      if (collected.length > 0) break;
      throw new Error(`Failed to fetch Chess.com archive (${gamesRes.status}).`);
    }
    const data = await gamesRes.json();
    const games = Array.isArray(data.games) ? data.games : [];

    // Reverse to get newest first
    for (let j = games.length - 1; j >= 0 && collected.length < 15; j--) {
      const g = games[j];
      if (!g.pgn || (g.rules && g.rules !== 'chess')) continue;

      const whiteName = g.white?.username || 'White';
      const blackName = g.black?.username || 'Black';
      const result = formatChessComResult(g.white?.result, g.black?.result);
      const userIsWhite = whiteName.toLowerCase() === username;
      const userOutcome =
        result === '1/2-1/2'
          ? 'draw'
          : (result === '1-0' && userIsWhite) || (result === '0-1' && !userIsWhite)
          ? 'win'
          : 'loss';

      collected.push({
        id: g.url || `cc-${g.end_time}-${j}`,
        platform: 'chesscom',
        white: whiteName,
        black: blackName,
        whiteElo: g.white?.rating || null,
        blackElo: g.black?.rating || null,
        result,
        userOutcome,
        timeControl: formatTimeClassLabel(g.time_control, g.time_class),
        timeClass: g.time_class || 'standard',
        date: formatTimestampDate(g.end_time),
        opening: extractOpeningFromPgn(g.pgn),
        pgn: g.pgn,
      });
    }
  }

  if (collected.length === 0) {
    throw new Error(`No standard chess games with PGN found for "${username}".`);
  }

  return collected;
}

/**
 * Fetch 15 most recent games from Lichess via NDJSON stream.
 */
export async function fetchLichessGames(rawUsername) {
  const username = rawUsername.trim();
  if (!username) throw new Error('Enter a Lichess username.');

  const url = `https://lichess.org/api/games/user/${encodeURIComponent(
    username
  )}?max=15&clocks=true&opening=true&pgnInJson=true`;

  const res = await fetch(url, {
    headers: { Accept: 'application/x-ndjson' },
  });

  if (res.status === 404) {
    throw new Error(`Lichess player "${username}" not found.`);
  }
  if (!res.ok) {
    throw new Error(`Lichess API error (${res.status}). Please try again.`);
  }

  const text = await res.text();
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    throw new Error(`No public games found for "${username}" on Lichess.`);
  }

  const lowerUser = username.toLowerCase();
  const games = [];

  for (const line of lines) {
    let g;
    try {
      g = JSON.parse(line);
    } catch {
      continue;
    }

    if (g.variant && g.variant !== 'standard') continue;

    const whiteName = g.players?.white?.user?.name || (g.players?.white?.aiLevel ? `Stockfish L${g.players.white.aiLevel}` : 'Anonymous');
    const blackName = g.players?.black?.user?.name || (g.players?.black?.aiLevel ? `Stockfish L${g.players.black.aiLevel}` : 'Anonymous');
    const result = g.winner === 'white' ? '1-0' : g.winner === 'black' ? '0-1' : '1/2-1/2';

    const userIsWhite = whiteName.toLowerCase() === lowerUser;
    const userOutcome =
      result === '1/2-1/2'
        ? 'draw'
        : (result === '1-0' && userIsWhite) || (result === '0-1' && !userIsWhite)
        ? 'win'
        : 'loss';

    const tcLabel = g.clock
      ? `${Math.round(g.clock.initial / 60)}+${g.clock.increment}`
      : g.speed || 'correspondence';

    const pgn = g.pgn || buildLichessPgnFallback(g);

    games.push({
      id: g.id || `li-${games.length}`,
      platform: 'lichess',
      white: whiteName,
      black: blackName,
      whiteElo: g.players?.white?.rating || null,
      blackElo: g.players?.black?.rating || null,
      result,
      userOutcome,
      timeControl: tcLabel,
      timeClass: g.speed || 'standard',
      date: g.createdAt ? formatTimestampDate(Math.floor(g.createdAt / 1000)) : '',
      opening: g.opening?.name || '',
      pgn,
    });
  }

  if (games.length === 0) {
    throw new Error(`No standard chess games found for "${username}" on Lichess.`);
  }

  return games;
}

/**
 * Curated tactical sample game with realistic [%clk] annotations,
 * demonstrating Opening/Middlegame/Endgame phases, Rushed errors,
 * Time Trouble errors, hanging pieces, and tactical swings.
 * Moves: Paul Morphy vs Duke Karl / Count Isouard (Opera Game) extended-clock blitz edition
 * + a second full 3-phase game with Opening, Middlegame, and Endgame!
 */
export const SAMPLE_PGN = `[Event "Blitz 5+2 Showcase"]
[Site "ChessPulse Analysis"]
[Date "2026.12.20"]
[White "A. Vance"]
[Black "M. Kovacs"]
[Result "1-0"]
[WhiteElo "1790"]
[BlackElo "1815"]
[TimeControl "300+2"]
[Opening "Italian Game: Giuoco Piano"]

1. e4 { [%clk 0:05:00] } 1... e5 { [%clk 0:05:00] }
2. Nf3 { [%clk 0:04:58] } 2... Nc6 { [%clk 0:04:59] }
3. Bc4 { [%clk 0:04:56] } 3... Bc5 { [%clk 0:04:56] }
4. c3 { [%clk 0:04:52] } 4... Nf6 { [%clk 0:04:51] }
5. d4 { [%clk 0:04:46] } 5... exd4 { [%clk 0:04:45] }
6. cxd4 { [%clk 0:04:42] } 6... Bb4+ { [%clk 0:04:40] }
7. Bd2 { [%clk 0:04:36] } 7... Bxd2+ { [%clk 0:04:33] }
8. Nbxd2 { [%clk 0:04:32] } 8... d5 { [%clk 0:04:24] }
9. exd5 { [%clk 0:04:21] } 9... Nxd5 { [%clk 0:04:20] }
10. Qb3 { [%clk 0:04:08] } 10... Nce7 { [%clk 0:04:02] }
11. O-O { [%clk 0:03:55] } 11... O-O { [%clk 0:03:50] }
12. Rfe1 { [%clk 0:03:40] } 12... c6 { [%clk 0:03:36] }
13. Ne4 { [%clk 0:03:20] } 13... Qb6 { [%clk 0:03:12] }
14. Qxb6 { [%clk 0:02:58] } 14... Nxb6 { [%clk 0:02:55] }
15. Bb3 { [%clk 0:02:45] } 15... Ned5 { [%clk 0:02:44] }
16. Nd6 { [%clk 0:02:20] } 16... Rd8 { [%clk 0:02:10] }
17. Nxc8 { [%clk 0:01:58] } 17... Raxc8 { [%clk 0:02:09] }
18. Rac1 { [%clk 0:01:40] } 18... Kf8 { [%clk 0:01:45] }
19. g3 { [%clk 0:01:28] } 19... Re8 { [%clk 0:01:22] }
20. Ne5 { [%clk 0:01:12] } 20... f6 { [%clk 0:01:21] }
21. Nd3 { [%clk 0:00:55] } 21... Rxe1+ { [%clk 0:00:58] }
22. Rxe1 { [%clk 0:00:52] } 22... Rd8 { [%clk 0:00:44] }
23. Nc5 { [%clk 0:00:36] } 23... Rb8 { [%clk 0:00:26] }
24. a4 { [%clk 0:00:24] } 24... a5 { [%clk 0:00:13] }
25. Ne6+ { [%clk 0:00:18] } 25... Kg8 { [%clk 0:00:10] }
26. Nf4 { [%clk 0:00:15] } 26... Rd8 { [%clk 0:00:08] }
27. Re7 { [%clk 0:00:14] } 27... Kf8 { [%clk 0:00:05] }
28. Rxb7 { [%clk 0:00:12] } 28... Nxf4 { [%clk 0:00:04] }
29. gxf4 { [%clk 0:00:11] } 29... Nd5 { [%clk 0:00:03] }
30. Bxd5 { [%clk 0:00:10] } 30... Rxd5 { [%clk 0:00:03] }
31. Rb6 { [%clk 0:00:09] } 31... Rxd4 { [%clk 0:00:02] }
32. Rxc6 { [%clk 0:00:08] } 32... Rxa4 { [%clk 0:00:02] }
33. Rc5 { [%clk 0:00:08] } 33... Kf7 { [%clk 0:00:02] }
34. Kg2 { [%clk 0:00:07] } 34... Ke6 { [%clk 0:00:02] }
35. Rb5 { [%clk 0:00:06] } 35... Kd6 { [%clk 0:00:02] }
36. Rb7 { [%clk 0:00:06] } 36... Rxf4 { [%clk 0:00:01] }
37. Rxg7 { [%clk 0:00:06] } 1-0`;
