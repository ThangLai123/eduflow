import type { Plugin, ViteDevServer } from 'vite';

/**
 * EDUFLOW V2 – PHASE 05C (MỤC XXV):
 * Khóa triệt để các endpoint V1 (`/api/generate-exam`, `/api/regenerate-question`)
 * trong Vite dev middleware để KHÔNG cho phép bất kỳ tài khoản FREE/BASIC hoặc
 * request chưa xác thực nào gọi trực tiếp Gemini API vượt qua Subscription & Quota.
 *
 * Toàn bộ tác vụ AI tạo đề & đổi câu hỏi đã được hợp nhất vào Supabase Edge Function
 * `ai-teaching-assistant` (xác thực JWT + gói PLUS + `rpc_reserve_ai_quota`).
 */
export function viteExamApiPlugin(): Plugin {
  return {
    name: 'vite-exam-api-plugin',
    configureServer(server: ViteDevServer) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split('?')[0];

        if (
          (url === '/api/generate-exam' || url === '/api/regenerate-question') &&
          req.method === 'POST'
        ) {
          res.statusCode = 410;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(
            JSON.stringify({
              success: false,
              error: 'V1_AI_API_DEPRECATED',
              message:
                'API tạo đề V1 đã bị ngừng hỗ trợ để bảo vệ phân quyền gói PLUS và hạn mức AI. Vui lòng sử dụng Trợ lý Tạo Bài Kiểm Tra Thông Minh qua Supabase Edge Function ai-teaching-assistant.',
            })
          );
          return;
        }

        next();
      });
    },
  };
}
