# Contributing

You need Python 3.9+ and Node 24. Nothing else is installed, and you can work on most of the code without Herdr.

## 1. Set up

```sh
git clone <this repository> herdr-ops && cd herdr-ops
./dev.py check
```

On Windows, run this inside WSL. Everything should say `passed`. `Mods in Herdr` says `skipped` if you don't have Herdr.

## 2. Change it

- Find the feature in the [feature map](AGENTS.md#feature-map): it names the files, the tests and the image.
- Read the [rules](AGENTS.md#rules) once. They are short, and they apply to people and to AI agents.
- Changing what people see? Start with a page of options to try: [how](design/AGENTS.md).
- Write a test that fails first, when the behavior changes.
- The files in `shared/` are copied into the mods that use them: after an edit, run `./ops.py share`.

To see it, if you have Herdr:

```sh
./dev.py demo
```

It opens a second Herdr with made-up spaces and pull requests, next to your own and apart from it. GitHub, the AI tools and the task tracker are stand-ins, so you can click anything, including **Merge**. What you save shows up in it. Ctrl+C closes and deletes it.

## 3. Prove it

```sh
./dev.py check
```

It names each problem and what to do about it.

If the screen changed, look at it in the demo and retake its image: `./dev.py shots pr-panel` writes `docs/images/pr-panel.png`, and without a name it retakes all of them in about three minutes. That part clicks for you, so it works only on Windows with WSL for now; elsewhere, take the picture from the demo by hand. Never use real data: no organization, person or task. The video is rebuilt only by the maintainer.

`./ops.py install` puts your version in your own Herdr. It keeps a copy of what it replaces, and `./ops.py restore` undoes it.

## 4. Send it

Open a pull request and fill in the template, including what you did not test. CI runs the same `./dev.py check` on Linux, macOS and Windows, without Herdr: if you have Herdr, your own run is the only proof that it loads the mods.
