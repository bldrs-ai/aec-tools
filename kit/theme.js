// Which theme an app page shows. Kept apart from bldrs-app.js so it can be
// tested without a page.

export const DAY = 'day'
export const NIGHT = 'night'


/**
 * @param {*} mode
 * @return {boolean}
 */
export function isThemeMode(mode) {
  return mode === DAY || mode === NIGHT
}


/**
 * The theme to show, most specific wish first: a theme the app's author
 * locked on the page, then the one this user chose for the app, then the
 * host's (Bldrs Share's), then the operating system's.
 *
 * @param {object} wishes
 * @param {string} [wishes.locked] `data-theme` of a page marked `data-theme-locked`
 * @param {string} [wishes.override] the user's choice for this app
 * @param {string} [wishes.host] the theme the host last sent
 * @param {boolean} [wishes.osPrefersDark]
 * @return {string} 'day' or 'night'
 */
export function resolveTheme({locked, override, host, osPrefersDark} = {}) {
  for (const wish of [locked, override, host]) {
    if (isThemeMode(wish)) {
      return wish
    }
  }
  return osPrefersDark ? NIGHT : DAY
}
