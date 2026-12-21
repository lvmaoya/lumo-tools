const byId = id => document.getElementById(id);
const behaviors = ['愿意轮流使用玩具','主动邀请伙伴加入游戏','能自己收拾餐具','会整理自己的衣物','愿意讲述自己的发现','会听伙伴把话说完','愿意尝试不同的搭法','喜欢用画表达想法'];
for (const behavior of behaviors) {
  const label = document.createElement('label');
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.value = behavior;
  label.append(box, behavior);
  byId('choices').append(label);
}
const result = byId('result');
function sync() {
  byId('paper').textContent = result.value;
  byId('count').textContent = Array.from(result.value.trim()).length + ' 字';
  for (const id of ['copy','print']) byId(id).disabled = !result.value.trim();
}
function sentence(value) {
  return /[。！？!?…]$/.test(value) ? value : value + '。';
}
document.querySelector('form').onsubmit = event => {
  event.preventDefault();
  const detail = byId('moment').value.trim();
  const selected = Array.from(document.querySelectorAll(':checked'), box => box.value);
  if (!detail && !selected.length) {
    byId('feedback').textContent = '请写下一幕观察，或勾选一项行为。';
    byId('moment').focus();
    return;
  }
  const name = byId('child').value.trim();
  const family = byId('reader').value === '家长';
  const subject = family ? name || '孩子' : '你';
  const paragraphs = [family ? (name ? name + '的家长' : '家长朋友') + '，您好！' : (name || '小朋友') + '：'];
  if (detail) paragraphs.push(sentence(detail));
  if (selected.length) paragraphs.push('这学期，' + subject + selected.join('，也') + '。');
  const goal = byId('goal').value.trim();
  if (goal) paragraphs.push(sentence((family ? '接下来，我们想陪' + subject + '一起试试：' : '下学期，老师想和你一起试试：') + goal));
  else paragraphs.push(family ? '也想听听孩子在家里常提起哪件事，开学时我们再聊聊。' : '等开学见面时，也给老师讲讲你假期里最喜欢的一件事吧！');
  result.value = paragraphs.join('\n\n');
  sync();
  byId('feedback').textContent = '已写好，可以继续修改。';
  if (matchMedia('(max-width:720px)').matches) result.scrollIntoView({block:'center'});
};
result.oninput = sync;
byId('print').onclick = () => window.print();
byId('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(result.value);
    byId('feedback').textContent = '全文已复制。';
    byId('copy').textContent = '已复制';
    setTimeout(() => byId('copy').textContent = '复制全文', 1500);
  } catch {
    result.select();
    byId('feedback').textContent = '请复制已选中的文字。';
  }
};
