import type { Plugin, ViteDevServer } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Đọc GEMINI_API_KEY từ .env.local hoặc .env ở tầng server Node.js.
 * Tuyệt đối không gửi khóa này về trình duyệt frontend.
 */
function getServerApiKey(rootDir: string): string {
  const envFiles = ['.env.local', '.env'];
  for (const file of envFiles) {
    const fullPath = path.join(rootDir, file);
    if (fs.existsSync(fullPath)) {
      const content = fs.readFileSync(fullPath, 'utf8');
      const lines = content.split('\n');
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx !== -1) {
          const key = trimmed.slice(0, eqIdx).trim();
          let val = trimmed.slice(eqIdx + 1).trim();
          if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1);
          }
          if ((key === 'GEMINI_API_KEY' || key === 'GOOGLE_API_KEY') && val) {
            return val;
          }
        }
      }
    }
  }
  return process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
}

/**
 * Vite Plugin cung cấp các endpoint API bảo mật phía Server cho tính năng AI
 */
export function viteExamApiPlugin(): Plugin {
  return {
    name: 'vite-exam-api-plugin',
    configureServer(server: ViteDevServer) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url?.split('?')[0];

        // Endpoint 1: POST /api/generate-exam
        if (url === '/api/generate-exam' && req.method === 'POST') {
          let bodyStr = '';
          req.on('data', (chunk) => {
            bodyStr += chunk;
          });

          req.on('end', async () => {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            const apiKey = getServerApiKey(server.config.root);
            if (!apiKey) {
              res.statusCode = 400;
              res.end(
                JSON.stringify({
                  success: false,
                  error: 'MISSING_API_KEY',
                  message:
                    'Chưa cấu hình GEMINI_API_KEY. Vui lòng thêm GEMINI_API_KEY=your_key vào file .env.local trong thư mục dự án và khởi động lại.'
                })
              );
              return;
            }

            try {
              const body = JSON.parse(bodyStr);

              // Kiểm tra tham số đầu vào tối thiểu
              if (!body.title || !body.lessonPlan || !body.totalQuestions) {
                res.statusCode = 400;
                res.end(
                  JSON.stringify({
                    success: false,
                    error: 'INVALID_REQUEST',
                    message: 'Thiếu thông tin giáo án hoặc số lượng câu hỏi.'
                  })
                );
                return;
              }

              // Gọi dịch vụ AI phía server
              const servicePath = '../services/geminiExamService';
              const { callGeminiToGenerateExam } = await import(servicePath);
              const exam = await callGeminiToGenerateExam(body, apiKey);

              res.statusCode = 200;
              res.end(JSON.stringify({ success: true, exam }));
            } catch (err: any) {
              console.error('[API Server Error /api/generate-exam]:', err);
              res.statusCode = 500;
              res.end(
                JSON.stringify({
                  success: false,
                  error: 'AI_GENERATION_FAILED',
                  message: err.message || 'Lỗi xử lý khi tạo đề kiểm tra bằng AI.'
                })
              );
            }
          });
          return;
        }

        // Endpoint 2: POST /api/regenerate-question
        if (url === '/api/regenerate-question' && req.method === 'POST') {
          let bodyStr = '';
          req.on('data', (chunk) => {
            bodyStr += chunk;
          });

          req.on('end', async () => {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            const apiKey = getServerApiKey(server.config.root);
            if (!apiKey) {
              res.statusCode = 400;
              res.end(
                JSON.stringify({
                  success: false,
                  error: 'MISSING_API_KEY',
                  message: 'Chưa cấu hình GEMINI_API_KEY trong file .env.local.'
                })
              );
              return;
            }

            try {
              const body = JSON.parse(bodyStr);
              const servicePath = '../services/geminiExamService';
              const { callGeminiToRegenerateQuestion } = await import(servicePath);
              const question = await callGeminiToRegenerateQuestion(
                body.question,
                body.lessonTitle,
                body.contentSnippet || '',
                apiKey
              );

              res.statusCode = 200;
              res.end(JSON.stringify({ success: true, question }));
            } catch (err: any) {
              console.error('[API Server Error /api/regenerate-question]:', err);
              res.statusCode = 500;
              res.end(
                JSON.stringify({
                  success: false,
                  error: 'REGENERATE_FAILED',
                  message: err.message || 'Không thể tạo lại câu hỏi.'
                })
              );
            }
          });
          return;
        }

        next();
      });
    }
  };
}
