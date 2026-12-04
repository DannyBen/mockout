import Colors from '../core/colors.js';
import Project from '../core/project.js';

// Palette drafts stay outside the project until Save. Preview never records
// history or writes storage; the editor's onSave records one undo operation.
export function createPaletteEditor(ui, { state, selectedColor, color, theme, onPreview, onLayout, onPick, onSave, onDelete }) {
  const palettes = () => state().palettes ?? [];
  const get = id => palettes().find(palette => palette.id === id);
  let paletteId = null, draft = null, activeTheme = theme(), customSide = activeTheme;
  let error = '', hexDirty = false, hexEditing = false, hexText = '', hexError = '';
  const editingSide = () => {
    if (draft?.dark?.mode === 'custom') return customSide;
    return draft?.dark ? activeTheme : 'light';
  };
  const recipe = () => Colors.paletteRecipe(draft, editingSide());
  const find = selector => document.querySelector(`#box-color-picker ${selector}`);
  const increment = axis => axis === 'c' ? .001 : .1;
  const rounded = (value, axis) => Number((Math.round(value / increment(axis)) * increment(axis)).toFixed(3));
  const stepPosition = (value, [min, max]) => {
    const extent = value < 0 ? -min : max;
    return extent > 0 ? Math.max(-1, Math.min(1, value / extent)) : 0;
  };
  const stepValue = (position, [min, max], axis) => rounded(position * (position < 0 ? -min : max), axis);

  function updateChannels(group, values) {
    const dark = editingSide() === 'dark';
    const target = dark && draft.dark.mode === 'custom' ? draft.dark : draft;
    // Inverse uses the same transformation in either direction.
    if (dark && draft.dark.mode === 'inverse' && values.l !== undefined) {
      values = { ...values, l: group === 'base' ? 100 - values.l : -values.l };
    }
    Object.assign(target[group], values);
  }

  function entries(palette, current) {
    if (current) return Array.from({ length: draft.count }, (_, index) => ({
      id: index, color: Colors.toHex(Colors.paletteValue(current, index)), name: `${draft.name || 'Palette'} ${index + 1}`,
    }));
    const items = palette ? palette.colors.map(id => state().swatches.find(item => item.id === id)) : [];
    return items.map(item => ({ ...item, color: color(item.id) }));
  }

  function render() {
    const nextTheme = theme();
    if (activeTheme !== nextTheme) {
      const previousSide = editingSide();
      activeTheme = customSide = nextTheme;
      if (previousSide !== editingSide() && draft.dark?.mode !== 'same') {
        hexDirty = false; hexEditing = false; hexError = '';
      }
    }
    const palette = get(paletteId) ?? palettes()[0];
    paletteId = palette?.id ?? null;
    const selectedId = selectedColor();
    const current = draft ? recipe() : null;
    ui.update({ palette: {
      api, paletteId, selectedId, draft: draft && structuredClone(draft), side: editingSide(), error, hexError,
      hex: hexDirty || hexEditing ? hexText : current ? Colors.toHex(current.base).toUpperCase() : '',
      label: draft?.name || (draft ? 'New palette' : palette?.name || 'No palettes'),
      palettes: palettes(), entries: entries(palette, current), canEdit: Boolean(palette), counts: [3, 6, 9],
      unassigned: Colors.isUnassigned(state(), selectedId) ? { id: selectedId, color: color(selectedId) } : null,
      recipe: current && structuredClone(current),
    } });
  }

  function focus() {
    (selectedColor() === null ? find('[data-transparent]')
      : find('[data-unassigned][aria-pressed="true"]') || find('[data-palette-colors] [aria-selected="true"]') || find('[data-palette-colors] button') || find('[data-palette-name]'))?.focus();
  }
  function begin(edit) {
    const palette = get(paletteId);
    if (edit && !palette) return;
    const selectedId = selectedColor();
    const selected = state().swatches.find(item => item.id === selectedId);
    const base = palette?.base ?? Colors.fromHex(selected ? Colors.hexFor(state().swatches, selected.id, palettes()) : '#4393e1');
    draft = edit ? structuredClone(palette) : {
      name: 'Palette', count: palette?.count ?? 6, base: { ...base },
      step: palette ? { ...palette.step } : { l: base.l >= 50 ? -8 : 8, c: 0, h: 0 }, dark: { mode: 'inverse' },
    };
    customSide = theme();
    hexDirty = false; hexEditing = false; hexError = ''; error = '';
    onLayout();
    find('[data-palette-title]').focus(); find('[data-palette-title]').select();
  }
  function cancel() {
    const editing = Boolean(draft.id);
    draft = null; hexDirty = false; hexEditing = false; hexError = ''; error = '';
    onLayout();
    find(editing ? '[data-edit-palette]' : '[data-palette-name]').focus();
  }
  function applyHex(report = false) {
    if (!hexDirty) return true;
    const value = hexText.trim().replace(/^#/, '');
    if (!/^(?:[\da-f]{3}|[\da-f]{6})$/i.test(value)) {
      hexError = 'Enter three or six hex digits, with or without #.';
      render();
      if (report) find('[data-palette-hex]').reportValidity();
      return false;
    }
    const expanded = value.length === 3 ? [...value].map(digit => digit + digit).join('') : value;
    updateChannels('base', Colors.fromHex('#' + expanded));
    hexDirty = false; hexError = ''; error = ''; onPreview();
    return true;
  }
  function save() {
    if (!applyHex(true)) return;
    const invalid = [...find('[data-palette-editor]').querySelectorAll('input[type="number"]')]
      .find(input => input.value === '' || !input.validity.valid);
    if (invalid) { invalid.reportValidity(); invalid.focus(); return; }
    if (!draft.name.trim()) { error = 'Enter a palette name.'; render(); find('[data-palette-title]').focus(); return; }
    try { paletteId = onSave(draft); }
    catch (issue) { error = issue.message; render(); return; }
    draft = null; error = ''; onLayout(); focus();
  }
  function remove() {
    if (draft || !get(paletteId)) return;
    try { onDelete(paletteId); }
    catch (issue) { error = issue.message; render(); return; }
    paletteId = palettes()[0]?.id ?? null; error = ''; onLayout(); focus();
  }

  const api = {
    render, focus, begin, cancel, save, remove,
    open(keepPalette = false) {
      draft = null; error = '';
      if (!keepPalette || !get(paletteId)) {
        const id = selectedColor();
        paletteId = palettes().find(palette => palette.colors.includes(id))?.id ?? get(paletteId)?.id ?? palettes()[0]?.id ?? null;
      }
      render();
    },
    preview(id, activeTheme) {
      const index = draft?.id && get(draft.id)?.colors.indexOf(id);
      if (!Number.isInteger(index) || index < 0 || index >= draft.count) return null;
      const hex = Colors.toHex(Colors.paletteValue(draft, index, activeTheme));
      return draft.dark ? hex : Project.resolveColor(hex, state().swatches.find(item => item.id === id)?.dark, activeTheme);
    },
    hasDraft: () => draft !== null,
    pick(id) { if (!draft && id !== selectedColor()) onPick(id); },
    choose(id) { paletteId = id || null; onLayout(); },
    rename(name) { draft.name = name; error = ''; render(); },
    setCount(count) { draft.count = count; error = ''; onLayout(); },
    setHex(text) { hexEditing = true; hexDirty = true; hexText = text; applyHex(); },
    acceptHex() { hexEditing = false; if (draft && applyHex()) render(); },
    setMode(mode) {
      if (mode === draft.dark?.mode || !applyHex(true)) return;
      const side = editingSide();
      const nextDark = { ...draft.dark, mode };
      if (mode === 'custom') {
        if (side === 'dark' || !nextDark.base) {
          const { base, step } = Colors.paletteRecipe(draft, 'dark');
          Object.assign(nextDark, { base: { ...base }, step: { ...step } });
        }
        customSide = side;
      } else if (side === 'dark') {
        // Keep the edited dark recipe visible and derive the light recipe from it.
        const { base, step } = Colors.paletteRecipe({ ...recipe(), dark: { mode } }, 'dark');
        draft.base = { ...base }; draft.step = { ...step };
      }
      draft.dark = nextDark;
      onPreview();
    },
    setSide(value) { if (applyHex(true)) { customSide = value; onPreview(); } },
    copy() {
      if (draft?.dark?.mode !== 'custom' || !applyHex(true)) return;
      const source = Colors.paletteRecipe(draft, customSide === 'dark' ? 'light' : 'dark');
      Object.assign(recipe().base, source.base); Object.assign(recipe().step, source.step); error = ''; onPreview();
    },
    setChannel(axis, group, value) { updateChannels(group, { [axis]: value }); error = ''; onPreview(); },
    stepPosition, stepValue, increment, rounded,
    escape(event) {
      if (event.key === 'Escape' && draft) {
        event.preventDefault(); event.stopPropagation();
        // Native window keyboard handling also listens for Escape.
        event.nativeEvent.stopImmediatePropagation();
        cancel();
      }
    },
  };
  return api;
}
