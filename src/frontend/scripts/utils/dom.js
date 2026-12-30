// Finds elements by ID and updates the page’s status message.
export const $ = id => document.getElementById(id);
export const announce = message => { $('notice').textContent = message; };
