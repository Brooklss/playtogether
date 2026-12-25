# Working on PlayTogether together

`main` **is the live site**: whatever lands there is online two minutes later,
for everybody. So nobody works on `main` directly. Every change gets its own
branch (or fork) and comes in through a pull request.

## The steps

1. **Start from the newest `main`.**

   ```powershell
   git checkout main
   git pull
   git checkout -b my-change
   ```

   No write access to this repository? Press **Fork** on GitHub, clone your
   fork, and make the branch there.

2. **Work and save as often as you like.** Commits on your branch never touch
   the live site.

   ```powershell
   git add src/games/my-game
   git commit -m "What you changed"
   ```

3. **Test it yourself.** `npm run dev`, and for multiplayer open
   `http://localhost:5173/?net=local` in two tabs. Then `npm test`.

4. **Upload the branch and open a pull request.**

   ```powershell
   git push -u origin my-change
   ```

   GitHub then shows a **Compare & pull request** button. Say in a sentence or
   two what changed and how you tested it.

5. **Wait for the green check.** GitHub runs all tests and a full build
   (`Check`). Red means: don't merge, look at the details, push a fix to the
   same branch.

6. **Merge** with the button on GitHub once it is green and somebody else had a
   look. That publishes it.

## Rules that keep everyone's work safe

* One branch per game or change. Small pull requests are easier to check.
* Stay in your own folder, `src/games/<your game>/`. A new game needs only one
  line outside of it, in `src/games/registry.ts`. Changes to `src/platform/`
  affect **all** games: put them in their own pull request.
* Never `git push --force` to `main`. It deletes other people's work.
* GitHub says there is a conflict? Bring the newest `main` into your branch
  (`git fetch origin`, then `git merge origin/main`), keep **both** sides, test,
  and push again.
* Merge a finished change once instead of in many small steps while people are
  playing. Open pages update themselves, but it interrupts them for a moment.
