// What the editing page, its function and the owner's scripts must do the same way for a file
// under /data/. No imports: all of them load this file, each with its own packages.

// CloudFront wants reserved characters such as `&` left as they are, but browsers ask for a
// link as the page writes it, encoded or not: both paths are cleared.
export const cachePathsOf = (name) => [
  `/data/${encodeURI(name).replace(/#/g, '%23').replace(/\?/g, '%3F')}`,
  `/data/${encodeURIComponent(name)}`,
];

// The file card of the message box sits right above the list of changes: another rounding there
// would make one file look like two. The narrow no-break space keeps a figure and its unit on
// one line.
export const formatSize = (size) => {
  const number = (n) => String(Math.round(n * 10) / 10).replace('.', ',');
  // The thresholds sit where the rounded figure would read 1000 in the smaller unit.
  if (size >= 999.95e6) return `${number(size / 1e9)}\u202fGo`;
  if (size >= 999.5e3) return `${number(size / 1e6)}\u202fMo`;
  if (size >= 1e3) return `${Math.round(size / 1e3)}\u202fKo`;
  return `${size}\u202fo`;
};
