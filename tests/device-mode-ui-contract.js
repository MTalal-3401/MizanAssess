const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const js = fs.readFileSync(path.join(root, 'assets', 'js', 'device-mode-ui.js'), 'utf8');
const scrollJs = fs.readFileSync(path.join(root, 'assets', 'js', 'device-mode-scroll-hotfix.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'assets', 'css', 'device-mode-ui.css'), 'utf8');
const menuCss = fs.readFileSync(path.join(root, 'assets', 'css', 'device-mode-menu-hotfix.css'), 'utf8');
const laptopCss = fs.readFileSync(path.join(root, 'assets', 'css', 'laptop-navigation-ui.css'), 'utf8');
const scrollCss = fs.readFileSync(path.join(root, 'assets', 'css', 'device-mode-scroll-hotfix.css'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

assert.match(js, /mizanassess-device-mode/, 'Display preference must be persisted per device.');
assert.match(js, /orientation: portrait/, 'Auto mode must use orientation as a mobile signal.');
assert.match(js, /if\s*\(\s*w\s*<\s*1180\s*\)\s*return\s*'tablet'/, 'Auto mode must identify tablet-sized landscape layouts.');
for (const [mode, label] of [['auto', 'Auto'], ['laptop', 'Laptop'], ['tablet', 'Tablet'], ['mobile', 'Mobile']]) {
  assert.ok(js.includes(`['${mode}','${label}',`), `Display mode ${label} must be available to the user.`);
}
assert.match(js, /desktop-display-option/, 'Desktop display mode selector must offer the configured modes.');
assert.match(js, /renderDesktopShell/, 'Laptop and tablet modes must use the dedicated desktop navigation shell.');
assert.match(js, /desktop-user-trigger/, 'Desktop navigation must provide a profile menu instead of a loose logout button.');
assert.match(js, /renderMobileShell/, 'Mobile mode must have a dedicated shell rather than only scaled desktop CSS.');
assert.match(js, /mobile-bottom-nav/, 'Mobile mode must provide touch-first bottom navigation.');
assert.match(js, /mobile-more-drawer/, 'Mobile mode must provide an overflow navigation drawer.');
assert.match(css, /html\[data-device-mode="mobile"\]/, 'Mobile styling must be scoped to the selected mode.');
assert.match(css, /assessment-question-nav\{display:none!important\}/, 'Assessment navigation must simplify on mobile.');
assert.match(css, /student-attempts-row\{display:grid!important/, 'Attempt history must become mobile cards.');
assert.match(menuCss, /\.device-mode-menu\.open/, 'Three-dot display menu must have visible open-state styling.');
assert.match(laptopCss, /\.desktop-primary-nav/, 'Laptop navigation must style the dedicated primary navigation.');
assert.match(laptopCss, /\.desktop-user-menu\.open/, 'Laptop profile dropdown must have a visible open state.');
assert.match(scrollJs, /classList\?\.remove\('mobile-drawer-open'\)/, 'Changing away from Mobile must clear stale body scroll locks.');
assert.match(scrollCss, /html:not\(\[data-device-mode="mobile"\]\) body\.mobile-drawer-open/, 'Laptop and tablet modes must override stale mobile scroll locks.');
assert.match(html, /assets\/css\/device-mode-ui\.css/, 'Device mode CSS must load in production.');
assert.match(html, /assets\/css\/device-mode-menu-hotfix\.css/, 'Compact display mode menu CSS must load in production.');
assert.match(html, /assets\/css\/laptop-navigation-ui\.css/, 'Laptop navigation CSS must load in production.');
assert.match(html, /assets\/css\/device-mode-scroll-hotfix\.css/, 'Device mode scroll fix CSS must load in production.');
assert.match(html, /assets\/js\/device-mode-ui\.js/, 'Device mode controller must load in production.');
assert.match(html, /assets\/js\/device-mode-scroll-hotfix\.js/, 'Device mode scroll fix JS must load in production.');

console.log('Device mode UI contract checks passed.');
