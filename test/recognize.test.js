const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const info = require('../info.json');

const script = readFileSync(require.resolve('../main.js'), 'utf8');
const jobs = 'https://paddleocr.aistudio-app.com/api/v2/ocr/jobs';
const resultUrl = 'https://example.org/result.jsonl';
const submitted = { data: { jobId: 'job-1' } };
const done = { data: { state: 'done', resultUrl: { jsonUrl: resultUrl } } };
const record = (...texts) => JSON.stringify({
    result: { layoutParsingResults: texts.map(text => ({ markdown: { text } })) },
});

// 加载 Pot 的脚本入口，用虚拟时钟和预设响应测试，不访问真实服务。
function plugin(responses, token = ' test-token ', settings = {}) {
    const calls = [];
    let now = 0;
    const recognize = runInNewContext(script + ' recognize', {
        atob,
        Date: { now: () => now },
        setTimeout(resolve, ms) {
            now += ms;
            resolve();
        },
    });
    const http = {
        Body: { form: payload => ({ type: 'Form', payload }) },
        ResponseType: { Text: 2 },
        async fetch(url, options) {
            calls.push({ url, ...options });
            const data = responses.shift();
            if (data instanceof Error) throw data;
            if (data?.status) return { ok: false, status: data.status };
            return { ok: true, status: 200, data };
        },
    };
    const config = { [info.needs[0].key]: token, ...settings };
    return {
        calls,
        run: () => recognize('iVBORw==', info.language.auto, { config, utils: { http } }),
    };
}

test('Pot 配置提供 Access Token 输入框，未配置时不上传截图', async () => {
    assert.equal(info.plugin_type, 'recognize');
    assert.deepEqual(info.needs[0], { key: 'accessToken', display: 'Access Token', type: 'input' });
    const { run, calls } = plugin([], '  ');
    await assert.rejects(run(), /Access Token/);
    assert.equal(calls.length, 0);
});

test('上传 PNG，轮询至完成，不带 Token 下载 JSONL 并按页返回 Markdown', async () => {
    const { run, calls } = plugin([
        submitted,
        { data: { state: 'pending' } },
        { data: { state: 'running' } },
        done,
        [record('# 第一页\n内容', '', '第二页'), '', record('第三页'), ''].join('\r\n'),
    ]);
    assert.equal(await run(), '# 第一页\n内容\n\n第二页\n\n第三页');
    const [upload, ...rest] = calls;
    assert.equal(upload.url, jobs);
    assert.equal(upload.method, 'POST');
    assert.equal(upload.headers.Authorization, 'bearer test-token');
    assert.equal(upload.headers['Content-Type'], 'multipart/form-data');
    assert.equal(upload.body.type, 'Form');
    const { file, model, optionalPayload } = upload.body.payload;
    assert.equal(model, 'PaddleOCR-VL-1.8');
    assert.equal(file.mime, 'image/png');
    assert.deepEqual([...file.file], [137, 80, 78, 71]);
    assert.deepEqual(JSON.parse(optionalPayload), {
        useDocOrientationClassify: false, useDocUnwarping: false, useChartRecognition: false,
    });
    const download = rest.pop();
    assert.equal(rest.length, 3);
    for (const poll of rest) {
        assert.equal(poll.url, jobs + '/job-1');
        assert.equal(poll.method, 'GET');
        assert.equal(poll.headers.Authorization, 'bearer test-token');
    }
    assert.equal(download.url, resultUrl);
    assert.equal(download.method, 'GET');
    assert.equal(download.responseType, 2);
    assert.equal(download.headers, undefined);
});

test('连续等待两分钟后停止轮询', async () => {
    const pending = Array(25).fill({ data: { state: 'pending' } });
    const { run, calls } = plugin([submitted, ...pending]);
    await assert.rejects(run(), /超时/);
    assert.equal(calls.length, 25);
});

for (const [name, responses, expected] of [
    ['鉴权失败', [{ status: 401 }], /401.*Access Token/],
    ['缺少任务 ID', [{}], /任务 ID/],
    ['接口业务错误', [{ errorCode: 1201 }], /1201/],
    ['任务失败时隐藏 Token', [submitted, { data: { state: 'failed', errorMsg: '无效 test-token' } }], /无效 \*\*\*$/],
    ['未知状态', [submitted, { data: { state: 'paused' } }], /未知/],
    ['缺少结果地址', [submitted, { data: { state: 'done' } }], /下载地址/],
    ['结果地址失效', [submitted, done, { status: 403 }], /下载识别结果失败.*403/],
    ['请求异常时隐藏下载链接', [submitted, done, new Error(resultUrl)], /下载识别结果失败.*重试$/],
    ['无效 JSONL', [submitted, done, 'bad json'], /JSONL/],
    ['缺少页面', [submitted, done, '{}'], /页面数据/],
    ['无文字', [submitted, done, record('  ')], /未识别到文字/],
]) {
    test(name, () => assert.rejects(plugin(responses).run(), expected));
}

function recognizeText(text, formulaFormat) {
    return plugin([submitted, done, record(text)], undefined, { formulaFormat }).run();
}

test('旧配置默认紧凑，选原文时保留公式空格', async () => {
    const format = info.needs.find(item => item.key === 'formulaFormat');
    assert.equal(format.type, 'select');
    assert.equal(Object.keys(format.options)[0], 'compact');
    const input = '正文  不变，$ a + b = c $，下一行\n$$ x ^ { 2 } + y $$';
    assert.equal(await recognizeText(input), '正文  不变，$a+b=c$，下一行\n$$x^{2}+y$$');
    assert.equal(await recognizeText(input, 'original'), input);
});

test('保留命令与字母的分隔、嵌套文本、显式空格和换行', async () => {
    const input = String.raw`\( \sin x + \alpha  y = \text{for {all} x} \)
\[ \begin{aligned} x & = 1 \\ y & = \operatorname{arg max} z \ \end{aligned} \]`;
    const expected = String.raw`\(\sin x+\alpha y=\text{for {all} x}\)
\[\begin{aligned}x&=1\\y&=\operatorname{arg max}z\ \end{aligned}\]`;
    assert.equal(await recognizeText(input), expected);
});

test('不改写代码、金额和转义的美元符号', async () => {
    const prefix = '`$ x + y $`\n```latex\n$$ a + b $$\n```\n价格 $5 和 $10，另收 \\$20。';
    assert.equal(await recognizeText(prefix + ' $ x + z $'), prefix + ' $x+z$');
});

test('只去普通空格，保留微分、细空格、换行和对齐命令', async () => {
    const input = String.raw`$$ \begin{aligned}
  F ( x ) & = \int _ {0} ^ {x} t \, \mathrm{d} t \\
  & = \frac { x ^ {2} } { 2 } \quad \text{for all } x
\end{aligned} $$`;
    const expected = String.raw`$$\begin{aligned}
F(x)&=\int_{0}^{x}t\,\mathrm{d}t\\
&=\frac{x^{2}}{2}\quad\text{for all }x
\end{aligned}$$`;
    assert.equal(await recognizeText(input), expected);
    assert.equal(await recognizeText(expected), expected);
});

test('保留注释、逐字文本和带星号的算子名', async () => {
    const input = String.raw`$$ \operatorname*{arg max} x % keep  spaces
+ \verb|a b| + \, y $$`;
    const expected = String.raw`$$\operatorname*{arg max}x% keep  spaces
+\verb|a b|+\,y$$`;
    assert.equal(await recognizeText(input), expected);
});
