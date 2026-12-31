# Changing the interface

Every change to what people see or click starts with a page they can try, so they choose the look before any code exists. The only exceptions are a fix that brings back the intended look and a change the person has already described exactly.

1. **Understand the request.** Read the code of the screen. If it is not clear what bothers the person, say what you found and ask.
2. **Copy `template.html`** to `design/<topic>-options.html`. Git ignores the copy: it is for this decision only, so never commit it.
3. **Edit the four parts marked EDIT** and nothing else: styles, choices, example data, and the screen.
4. **Try it** in a browser: every option, starting point, scene and button. Then give the person the file's full path and stop. No app code yet.
5. **The person pastes their choices.** Turn them and their notes into the plan, with what the page did not cover, and build only that once they approve it.

## A page that helps to choose

- **Topics come from the request.** Usually two to seven, each a real decision. Leave out what has one sensible answer.
- **Two to five options each,** different enough to tell apart in the preview. Say what each one gives and what it costs, in plain words.
- **Suggest one.** `REC` is what you would pick for this request, and its text says why. Add a "Smallest change" starting point, and one or two for other tastes.
- **Today is always beside it.** `NOW` must match the app as it is, including the problem.
- **Scenes are the cases that matter:** the ones the person showed you, then empty, full and long names.
- **It looks like Herdr.** Take sizes, colors and icons from the mod's `main.js` and `.svg` files.
- **It works alone:** one file, no build, made-up data, nothing private.
