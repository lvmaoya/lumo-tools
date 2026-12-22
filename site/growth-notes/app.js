const byId = id => document.getElementById(id);
const domains = {
  '生活与运动': ['能自己收拾餐具','会整理自己的衣物','愿意尝试新的平衡动作'],
  '情绪与适应': ['会说出让自己担心的事','遇到困难时愿意求助','告别家人后能自己找到想玩的活动'],
  '同伴与合作': ['愿意轮流使用玩具','主动邀请伙伴加入游戏','遇到分歧时愿意商量玩法'],
  '语言与阅读': ['愿意讲述自己的发现','会听伙伴把话说完','能根据画面猜想故事的发展'],
  '探究与数学': ['愿意尝试不同的搭法','会按自己的规则给材料分类','喜欢比较两次尝试的结果'],
  '艺术与想象': ['喜欢用画表达想法','愿意用动作表现音乐的节奏','会给熟悉的故事编出新结尾']
};
for (const [domain, behaviors] of Object.entries(domains)) {
  const group = document.createElement('details');
  const title = document.createElement('summary');
  title.textContent = domain;
  group.append(title);
  for (const behavior of behaviors) {
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.value = behavior;
    label.append(box, behavior);
    group.append(label);
  }
  group.onchange = () => {
    const count = group.querySelectorAll(':checked').length;
    title.textContent = count ? domain + '（已选 ' + count + '）' : domain;
  };
  byId('choices').append(group);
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
  const selected = Array.from(byId('choices').querySelectorAll('input:checked'), box => box.value);
  const change = byId('change').value.trim();
  if (!detail && !selected.length && !change) {
    byId('feedback').textContent = '请写下一幕观察，或勾选一项行为。';
    byId('moment').focus();
    return;
  }
  const name = byId('child').value.trim();
  const family = byId('reader').value === '家长';
  const subject = family ? name || '孩子' : '你';
  const paragraphs = [family ? (name ? name + '的家长' : '家长朋友') + '，您好！' : (name || '小朋友') + '：'];
  if (detail) paragraphs.push(sentence(detail));
  if (change) paragraphs.push(sentence(change));
  for (let i = 0; i < selected.length; i += 2) {
    paragraphs.push((i === 0 ? '平日里，' : '') + subject + selected.slice(i, i + 2).join('，也') + '。');
  }
  const goal = byId('goal').value.trim();
  if (goal) paragraphs.push(sentence((family ? '接下来，我们想陪' + subject + '一起试试：' : '下学期，老师想和你一起试试：') + goal));
  else paragraphs.push(family ? '也想听听孩子在家里常提起哪件事，开学时我们再聊聊。' : '等开学见面时，也给老师讲讲你假期里最喜欢的一件事吧！');
  result.value = paragraphs.join('\n\n');
  result.dispatchEvent(new Event('input', {bubbles:true}));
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
