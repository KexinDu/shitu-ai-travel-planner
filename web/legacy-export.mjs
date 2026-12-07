import { oldData } from './workbench-client.mjs';

document.querySelector('#export').onclick = async () => {
  const result = document.querySelector('#result');
  try {
    const data = await oldData();
    if (!data) { result.textContent = '当前网址没有可导出的旧资料。'; return; }
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'shitu-legacy-' + data.importId + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    result.textContent = '备份已导出。请在 4174 工作台选择「导入旧数据」。';
  } catch (error) { result.textContent = error.message; }
};
