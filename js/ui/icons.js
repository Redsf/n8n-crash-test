// Material Symbols used for each disaster, on the rail, the marker and the fix list.
export const DISASTER_ICONS = {
  login: 'key_off', outage: 'cloud_off', empty: 'search_off', twice: 'repeat',
  blank: 'edit_off', nonsense: 'psychology_alt', stranger: 'person_alert', noreply: 'notifications_off',
};

// Safari centres SVG text by the length of the word, not of the icon it turns into.
// So icons inside the canvas are written as their single character instead of their name.
const CHARACTERS = {
  arrow_forward: 0xe5c8, bolt: 0xea0b, check_circle: 0xf0be, cloud_off: 0xe2c1, data_usage: 0xeff2, edit_off: 0xe950, key_off: 0xeb84,
  notifications_off: 0xe7f6, person_alert: 0xf567, play_arrow: 0xe037, psychology_alt: 0xf8ea, repeat: 0xe040, search_off: 0xea76, warning: 0xf083,
};
export const iconText = (name) => (CHARACTERS[name] ? String.fromCodePoint(CHARACTERS[name]) : name);
