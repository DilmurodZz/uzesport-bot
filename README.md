# UZESPORT Telegram bot

Greets players, shows buttons and opens the UZESPORT site as a Telegram Mini App.

- Runs for free on GitHub Actions (public repo = unlimited minutes). Each run lasts ~5h40m; a new run is scheduled every 5 hours and waits in line, so the bot stays online.
- The token is stored as the repository secret `BOT_TOKEN`, never in the code.
- To restart by hand: Actions → UZESPORT bot → Run workflow.
- To change texts or buttons: edit `bot.mjs` and push.
