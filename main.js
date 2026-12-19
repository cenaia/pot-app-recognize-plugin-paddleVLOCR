async function recognize(base64, lang, { config, utils }) {
    const token = config?.accessToken?.trim();
    if (!token) {
        throw new Error('请先在 PaddleOCR-VL 插件设置中填写 Access Token');
    }

    const { fetch, Body, ResponseType } = utils.http;
    const jobs = 'https://paddleocr.aistudio-app.com/api/v2/ocr/jobs';
    const authorization = { Authorization: `bearer ${token}` };

    async function request(url, stage, options) {
        let response;
        try {
            response = await fetch(url, { timeout: 30, ...options });
        } catch {
            // 网络异常可能包含带签名的结果地址，不直接展示原始异常。
            throw new Error(`${stage}失败，请检查网络连接或稍后重试`);
        }
        if (options.headers?.Authorization && [401, 403].includes(response.status)) {
            throw new Error(`鉴权失败（HTTP ${response.status}），请检查 Access Token 和服务权限`);
        }
        if (!response.ok) {
            throw new Error(`${stage}失败（HTTP ${response.status}）`);
        }
        if (response.data?.errorCode) {
            throw new Error(`${stage}失败（错误码 ${response.data.errorCode}）`);
        }
        return response.data;
    }

    const image = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
    const submission = await request(jobs, '提交识别任务', {
        method: 'POST',
        headers: { ...authorization, 'Content-Type': 'multipart/form-data' },
        body: Body.form({
            model: 'PaddleOCR-VL-1.8',
            optionalPayload: JSON.stringify({
                useDocOrientationClassify: false,
                useDocUnwarping: false,
                useChartRecognition: false,
            }),
            file: { file: image, fileName: 'screenshot.png', mime: 'image/png' },
        }),
    });

    const jobId = submission?.data?.jobId;
    if (!jobId) {
        throw new Error('PaddleOCR-VL 未返回任务 ID，请检查 Access Token 和服务额度');
    }

    const jobUrl = `${jobs}/${encodeURIComponent(jobId)}`;
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline) {
        const result = await request(jobUrl, '查询识别任务', {
            method: 'GET',
            headers: authorization,
        });
        const job = result?.data;
        switch (job?.state) {
            case 'pending':
            case 'running':
                await new Promise(resolve => setTimeout(resolve, 5000));
                break;
            case 'failed':
                throw new Error(job.errorMsg?.replaceAll(token, '***') || 'PaddleOCR-VL 识别失败');
            case 'done': {
                const url = job.resultUrl?.jsonUrl;
                if (typeof url !== 'string' || !url.startsWith('https://')) {
                    throw new Error('PaddleOCR-VL 未返回有效的结果下载地址');
                }
                // JSONL 可能包含多条记录，需显式按文本下载，不发送鉴权头。
                const jsonl = await request(url, '下载识别结果', {
                    method: 'GET',
                    responseType: ResponseType.Text,
                });
                return parseMarkdown(jsonl);
            }
            default:
                throw new Error('PaddleOCR-VL 返回了未知的任务状态');
        }
    }
    throw new Error('等待 PaddleOCR-VL 识别结果超时，请稍后重试');
}

function parseMarkdown(jsonl) {
    const pages = [];
    for (const line of jsonl.split('\n')) {
        if (!line.trim()) continue;
        let record;
        try {
            record = JSON.parse(line.trim());
        } catch {
            throw new Error('PaddleOCR-VL 返回的 JSONL 格式无效');
        }
        const results = record?.result?.layoutParsingResults;
        if (!Array.isArray(results)) {
            throw new Error('PaddleOCR-VL 返回的结果缺少页面数据');
        }
        for (const page of results) {
            const text = page?.markdown?.text;
            if (typeof text === 'string' && text.trim()) pages.push(text);
        }
    }
    if (!pages.length) throw new Error('PaddleOCR-VL 未识别到文字');
    return pages.join('\n\n').trim();
}
