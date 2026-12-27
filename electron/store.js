'use strict';
const fs = require('node:fs');

/** A small JSON file, written atomically and at most once every half second. */
class Store {
  constructor(file, defaults) {
    this.file = file;
    this.data = defaults;
    try {
      this.data = { ...defaults, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
    } catch (e) {
      // Keep an unreadable file for inspection rather than overwriting it.
      if (e.code !== 'ENOENT') try { fs.renameSync(file, `${file}.bad`); } catch { /* nothing to keep */ }
    }
  }

  save() {
    this.timer ??= setTimeout(() => this.flush(), 500);
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = undefined;
    try {
      fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.data));
      fs.renameSync(`${this.file}.tmp`, this.file);
    } catch (e) {
      console.error('Could not save', this.file, e.message);
    }
  }
}

module.exports = { Store };
