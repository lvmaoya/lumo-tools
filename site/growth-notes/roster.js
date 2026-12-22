(() => {
  const key = 'lumo.growth-notes.class.v1';
  const fields = ['child','reader','moment','change','goal','result'];
  const boxes = [...byId('choices').querySelectorAll('input')];
  const picker = byId('record');
  const status = byId('rosterStatus');
  let records = [];
  let current = '';
  let scratch = {};
  function capture() {
    const note = Object.fromEntries(fields.map(id => [id, byId(id).value]));
    note.behaviors = boxes.filter(box => box.checked).map(box => box.value);
    return note;
  }
  function restore(note) {
    for (const id of fields) byId(id).value = note[id] || (id === 'reader' ? '孩子' : '');
    for (const box of boxes) box.checked = (note.behaviors || []).includes(box.value);
    for (const group of byId('choices').children) group.onchange();
    byId('feedback').textContent = '';
    sync();
  }
  function menu() {
    picker.replaceChildren(new Option('单份临时记录',''));
    for (const row of records) picker.add(new Option((row.note.child || '未命名') + (row.note.result?.trim() ? ' · 已写' : ' · 待写'),row.id));
    picker.value = current;
    byId('removeRecord').disabled = !current;
    byId('exportNotes').disabled = !records.some(row => row.note.result?.trim());
  }
  function save() {
    try {
      localStorage.setItem(key, JSON.stringify({records,current}));
    } catch {
      status.textContent = '浏览器无法保存，请在离开前导出寄语。';
    }
  }
  function switchTo(id) {
    if (!current) scratch = capture();
    current = id;
    restore(records.find(row => row.id === id)?.note || scratch);
    menu();
    save();
  }
  try {
    const stored = JSON.parse(localStorage.getItem(key));
    if (Array.isArray(stored?.records)) {
      records = stored.records;
      const active = records.find(row => row.id === stored.current);
      if (active) {
        current = active.id;
        restore(active.note);
      }
    }
  } catch { status.textContent = '未能读取本地名册。'; }
  menu();
  picker.onchange = () => switchTo(picker.value);
  byId('importNames').onclick = () => {
    const names = byId('names').value.split(/\r?\n/).map(name => name.trim()).filter(Boolean);
    if (!names.length) { byId('names').focus(); return; }
    const added = names.map(child => ({id:crypto.randomUUID(),note:{child}}));
    records.push(...added);
    byId('names').value = '';
    status.textContent = '已加入 ' + added.length + ' 位幼儿。';
    switchTo(added[0].id);
  };
  document.addEventListener('input', event => {
    if (!current || !(fields.includes(event.target.id) || boxes.includes(event.target))) return;
    records.find(row => row.id === current).note = capture();
    menu();
    save();
  });
  byId('removeRecord').onclick = () => {
    if (!confirm('移除这位幼儿及其保存在本机的记录？')) return;
    records = records.filter(row => row.id !== current);
    switchTo(records[0]?.id || '');
  };
  byId('exportNotes').onclick = () => {
    const finished = records.filter(row => row.note.result?.trim());
    const text = finished.map(({note}) => (note.child || '未命名') + '\n' + note.result).join('\n\n────────\n\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF',text], {type:'text/plain;charset=utf-8'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = '班级期末寄语.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url),1000);
    status.textContent = '已导出 ' + finished.length + ' 份，待写 ' + (records.length - finished.length) + ' 份。';
  };
})();
