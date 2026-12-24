# Security

## Reporting a problem

Please don't describe a security problem in a public issue.

Open the repository's [Security tab](https://github.com/mshaheerz/fpp-tpp-shooter-starter/security) and choose **Report a vulnerability**. If that button isn't there, open an issue that only asks for a private way to get in touch, without any details.

Say what someone could do with the problem and how to repeat it. Only the newest version on `main` gets fixes.

## Known limits

These are by design and don't need a report:

- **Cheating online.** Each player's browser decides what its bullets hit, and the host's browser runs the match. Play with people you trust.
- **The development server.** `npm run dev` includes the Map Studio, which writes files. Never put it on the internet. Use `npm run build` and `npm start` instead.

Problems in the server that `npm start` runs (`server/`) are the most important to hear about, because it is the part meant for the internet.
