"""Games that keep a high score.

To give a new game a leaderboard, add its id here. The number is the highest
score the server accepts, so an obviously fake score is refused.

Pong is not listed: its leaderboard counts online wins, which the server records
itself (see routers/ws.py).
"""

SCORE_GAMES: dict[str, int] = {
    "snake": 397,  # a 20x20 board, starting from a snake of 3
    "breakout": 1_000_000,
    "2048": 4_000_000,
}
