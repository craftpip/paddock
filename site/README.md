# The website

[paddock.prrr.in](https://paddock.prrr.in) is the folder `docs/`, which GitHub Pages serves as it is. Nothing of it is part of the program.

- `site/pages/`: the front page, the Gallery, the Hub, the makers and publishing
- `site/text/`: the docs, in Markdown. The plugin guide comes from `ui/plugin-guide.md`
- `docs/css`, `docs/js`, `docs/img`, `docs/gallery`: written by hand. `docs/js/format.js` has the checks of the Hub's formats, and the tools in [paddock-hub](https://github.com/craftpip/paddock-hub) use the same file
- All other HTML in `docs/` is made by `node site/build.js`: run it after every change, also of a style or a script

The Hub's listing and items are in paddock-hub, and the website reads them from GitHub. To try the website here, that repo has to be beside this one.

```sh
node site/build.js
node site/try-pages.js     # every page at five sizes, the links, the search, the Hub
node site/sharp.js         # has every picture enough pixels for where it is shown, up to 3x?
node site/readable.js      # are the letters in every picture of the program 11 px or more?
node site/try.js           # the makers
node site/try-publish.js   # publishing, with a stand-in for the sign-in program
node site/facts.js         # do the docs still say what Paddock does?
node site/look.js <folder> /hub/   # pictures of a page
```
