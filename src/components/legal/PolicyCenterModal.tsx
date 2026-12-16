import React, { useEffect, useState } from 'react';
import { AlertTriangle, FileText, ShieldCheck, X } from 'lucide-react';

// ==============================================================================
// EDUFLOW V2 – PHASE 06C – TRUNG TÂM ĐIỀU KHOẢN & CHÍNH SÁCH DỊCH VỤ (DỰ THẢO)
// ==============================================================================
// - BAO GỒM ĐỦ 6 TÀI LIỆU THEO YÊU CẦU PHASE 06C (MỤC XII, XIII, XIV):
//   1. Điều khoản sử dụng
//   2. Chính sách quyền riêng tư
//   3. Chính sách thanh toán
//   4. Chính sách hủy và hoàn tiền
//   5. Chính sách sử dụng AI
//   6. Chính sách lưu trữ và bảo vệ dữ liệu (bao gồm dữ liệu học sinh)
// - Gắn nhãn rõ "BẢN DỰ THẢO – CHỜ CHỦ DỰ ÁN PHÊ DUYỆT".
// - TUYỆT ĐỐI KHÔNG bịa mã số thuế, pháp nhân, địa chỉ, số điện thoại hay email hỗ trợ.
// - KHÔNG tự tuyên bố tuân thủ đầy đủ pháp luật trước khi có rà soát pháp lý chính thức.
// ==============================================================================

export type PolicyDocumentId =
  | 'terms'
  | 'privacy'
  | 'payment'
  | 'refund'
  | 'ai_policy'
  | 'data_protection'
  | 'trial_anti_abuse';

export interface PolicyDocumentEntry {
  id: PolicyDocumentId;
  shortTitle: string;
  title: string;
  sections: Array<{ heading: string; bullets: string[] }>;
}

export const POLICY_DOCUMENTS: PolicyDocumentEntry[] = [
  {
    id: 'terms',
    shortTitle: 'Điều khoản sử dụng',
    title: '1. Điều khoản sử dụng dịch vụ EduFlow (Bản dự thảo)',
    sections: [
      {
        heading: 'Phạm vi dịch vụ & tài khoản',
        bullets: [
          'EduFlow là nền tảng số hỗ trợ giáo viên nhập điểm, quản lý lớp học, phân tích dữ liệu, soạn giáo án, thuyết giảng, hỏi đáp nhanh và xây dựng đề kiểm tra.',
          'Mỗi tài khoản giáo viên chịu trách nhiệm bảo mật thông tin đăng nhập, tự quản lý quyền truy cập và không chia sẻ tài khoản trả phí cho nhiều người dùng cùng lúc.',
          'Các công cụ thuộc gói FREE (Nhập điểm, Quản lý lớp, Tổng hợp & Phân tích) không giới hạn thời gian sử dụng. Các gói BASIC và PLUS cung cấp thêm tính năng chuẩn bị bài dạy và hạn mức AI theo chu kỳ đăng ký.',
        ],
      },
      {
        heading: 'Quyền sở hữu nội dung & trách nhiệm chuyên môn',
        bullets: [
          'Giáo viên giữ quyền sở hữu đối với danh sách lớp, bảng điểm, giáo án, bài thuyết giảng, câu hỏi và đề thi do mình tạo hoặc tải lên.',
          'Giáo viên có trách nhiệm rà soát độ chính xác chuyên môn, chuẩn Chương trình GDPT 2018 và tính phù hợp sư phạm trước khi sử dụng giảng dạy hoặc kiểm tra đánh giá học sinh.',
        ],
      },
      {
        heading: 'Thông tin chủ thể cung cấp dịch vụ (Chờ Chủ dự án điền trước khi mở bán)',
        bullets: [
          'Đơn vị vận hành: [Chờ Chủ dự án cung cấp tên pháp nhân / hộ kinh doanh]',
          'Mã số thuế & địa chỉ trụ sở: [Chờ Chủ dự án cung cấp]',
          'Kênh liên hệ hỗ trợ chính thức: [Chờ Chủ dự án cung cấp email/hotline chính thức]',
        ],
      },
    ],
  },
  {
    id: 'privacy',
    shortTitle: 'Quyền riêng tư',
    title: '2. Chính sách quyền riêng tư (Bản dự thảo)',
    sections: [
      {
        heading: 'Dữ liệu cá nhân được thu thập',
        bullets: [
          'Thông tin tài khoản giáo viên: họ tên, email, trường/đơn vị công tác, cấp học và môn giảng dạy.',
          'Dữ liệu nghiệp vụ do giáo viên chủ động nhập: lớp học, danh sách học sinh, điểm số, giáo án, đề thi và yêu cầu hỗ trợ.',
          'Dữ liệu kỹ thuật & giao dịch: trạng thái gói dịch vụ, mã đơn hàng thanh toán, nhật ký sử dụng hạn mức AI (không lưu mật khẩu dạng rõ, không lưu số thẻ ngân hàng).',
        ],
      },
      {
        heading: 'Cơ sở tham chiếu pháp lý & quyền của người dùng',
        bullets: [
          'Tham chiếu khung quy định Việt Nam (đối chiếu ngày 26/11/2026): Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15 (hiệu lực 01/01/2026), Nghị định 13/2023/NĐ-CP và Luật Bảo vệ quyền lợi người tiêu dùng số 19/2023/QH15.',
          'Giáo viên có quyền xem, chỉnh sửa hồ sơ, xuất dữ liệu của mình (Excel/Word/PDF) và gửi yêu cầu xóa dữ liệu tài khoản theo quy trình hỗ trợ.',
          'Lưu ý: Bản dự thảo này cần được Chủ dự án và cố vấn pháp lý rà soát hoàn thiện trước khi công bố chính thức.',
        ],
      },
    ],
  },
  {
    id: 'payment',
    shortTitle: 'Chính sách thanh toán',
    title: '3. Chính sách thanh toán & kích hoạt gói (Bản dự thảo)',
    sections: [
      {
        heading: 'Phương thức thanh toán & tự động kích hoạt',
        bullets: [
          'Thanh toán thực hiện qua chuyển khoản ngân hàng VietQR (tích hợp cổng thanh toán payOS). EduFlow KHÔNG lưu thông tin thẻ hay tài khoản ngân hàng và KHÔNG tự động trừ tiền gia hạn.',
          'Bảng giá công khai niêm yết bằng VND cho gói cá nhân và gói nhóm theo chu kỳ 1, 3 và 12 tháng. Báo giá trước khi tạo đơn thể hiện số tiền sau ưu đãi và khấu trừ. Đơn đã tạo giữ số tiền đã xác nhận trong thời hạn thanh toán.',
          'Hệ thống chỉ kích hoạt gói khi giao dịch chuyển khoản được máy chủ xác minh thành công qua webhook/đối soát payOS.',
        ],
      },
      {
        heading: 'Nâng cấp, gia hạn, hết hạn và hóa đơn chứng từ',
        bullets: [
          'Nâng cấp từ BASIC lên PLUS giữa kỳ: giáo viên có thể nâng cấp bất kỳ lúc nào. Hệ thống tự động khấu trừ giá trị phần thời gian chưa sử dụng của gói BASIC (tính theo số tiền thực trả của từng chu kỳ BASIC đã thanh toán) vào giá gói PLUS mới; gói PLUS mới bắt đầu hiệu lực ngay khi giao dịch được xác minh.',
          'Không hỗ trợ hạ từ gói trả phí cao (PLUS) xuống gói thấp (BASIC) hoặc hủy quyền lợi đã thanh toán về FREE giữa kỳ; bạn có thể đăng ký BASIC sau khi gói PLUS hết hạn.',
          'Khi gia hạn cùng gói trước ngày hết hạn, thời hạn mới được cộng nối tiếp vào ngày hết hạn hiện tại (không làm mất ngày đã thanh toán).',
          'Khi gói hết hạn và không gia hạn, tài khoản tự động quay về quyền FREE; toàn bộ lớp học, điểm số, giáo án và đề thi cũ vẫn được bảo toàn nguyên vẹn.',
          'Khi giá trị gói đã trả còn lại bằng hoặc lớn hơn giá gói nâng cấp, gói hiện tại tiếp tục có hiệu lực. Bạn có thể chọn chu kỳ phù hợp nếu hệ thống đề xuất hoặc liên hệ EduFlow để được hỗ trợ.',
          'Trường hợp giao dịch đến muộn sau khi đơn hết hạn hoặc gói gốc thay đổi trong lúc chờ thanh toán: giao dịch vẫn được ghi nhận đầy đủ và chuyển sang trạng thái cần đối soát để hỗ trợ xử lý minh bạch, không làm mất tiền của giáo viên.',
          'Nghĩa vụ thuế và xuất hóa đơn điện tử (tham chiếu Nghị định 123/2020/NĐ-CP & Nghị định 70/2025/NĐ-CP): [Chờ Chủ dự án hoàn thiện quy trình xuất hóa đơn điện tử trước khi mở bán].',
        ],
      },
    ],
  },
  {
    id: 'refund',
    shortTitle: 'Hủy & Hoàn tiền',
    title: '4. Chính sách hủy gói và hoàn tiền (Bản dự thảo chờ phê duyệt)',
    sections: [
      {
        heading: 'Các trường hợp xem xét đối soát & hoàn tiền',
        bullets: [
          'Thanh toán trùng đơn hoặc chuyển khoản nhầm hai lần cho cùng một chu kỳ gói.',
          'Chuyển khoản sai số tiền so với giá trị đơn hàng (đơn rơi vào trạng thái cần đối soát).',
          'Đã chuyển khoản thành công và xác minh được giao dịch ngân hàng nhưng hệ thống không thể kích hoạt dịch vụ.',
          'Sự cố kỹ thuật nghiêm trọng kéo dài từ phía hệ thống khiến giáo viên không thể sử dụng tính năng trả phí.',
        ],
      },
      {
        heading: 'Các trường hợp cần Chủ dự án chốt điều kiện cụ thể trước khi mở bán',
        bullets: [
          'Yêu cầu hủy gói tự nguyện khi giáo viên chưa sử dụng lượt AI nào hoặc đã sử dụng một phần hạn mức AI trong kỳ: [Chờ Chủ dự án phê duyệt tỷ lệ/điều kiện cụ thể].',
          'Thời hạn tiếp nhận yêu cầu và thời gian chuyển hoàn ngân hàng (ví dụ 3–7 ngày làm việc): [Chờ Chủ dự án phê duyệt].',
          'Mọi giao dịch hoàn tiền chỉ được xác nhận khi có chứng từ đối soát ngân hàng hợp lệ; EduFlow không cam kết hoàn tiền vô điều kiện.',
        ],
      },
    ],
  },
  {
    id: 'ai_policy',
    shortTitle: 'Chính sách sử dụng AI',
    title: '5. Chính sách sử dụng Trợ lý AI (Bản dự thảo)',
    sections: [
      {
        heading: 'Vai trò hỗ trợ & giới hạn chuyên môn',
        bullets: [
          'Trợ lý AI trên EduFlow (Google Gemini) chỉ đóng vai trò công cụ gợi ý bản nháp giáo án, kế hoạch tuần, lời giảng, câu hỏi nhanh và đề kiểm tra; KHÔNG thay thế vai trò chuyên môn của giáo viên và KHÔNG đảm bảo chính xác tuyệt đối 100%.',
          'Giáo viên cần kiểm tra lại kiến thức, công thức toán/khoa học, đáp án và biểu điểm trước khi giảng dạy hoặc phát đề cho học sinh.',
        ],
      },
      {
        heading: 'Hạn mức AI & bảo mật dữ liệu gửi AI',
        bullets: [
          'Hạn mức AI được tính theo ngày và theo tháng (múi giờ Việt Nam): BASIC 8 lượt/ngày – 40 lượt/tháng; PLUS 25 lượt/ngày – 180 lượt/tháng. Nếu máy chủ AI lỗi và không tạo được kết quả hợp lệ, hệ thống tự hoàn lại lượt sử dụng cho giáo viên.',
          'EduFlow KHÔNG gửi danh sách học sinh, điểm số hay thông tin định danh học sinh đến dịch vụ AI. Giáo viên không nên tự nhập họ tên, số điện thoại, CCCD hay thông tin nhạy cảm của học sinh vào ô yêu cầu AI.',
          'Chính sách nhà cung cấp AI (đối chiếu 26/11/2026): Phải vận hành trên Google Gemini API Paid Tier (có gắn thanh toán Google Cloud) để dữ liệu prompt không bị sử dụng huấn luyện mô hình.',
        ],
      },
    ],
  },
  {
    id: 'data_protection',
    shortTitle: 'Bảo vệ dữ liệu học sinh',
    title: '6. Chính sách lưu trữ & bảo vệ dữ liệu học sinh (Bản dự thảo)',
    sections: [
      {
        heading: 'Nguyên tắc tối thiểu hóa & cách ly dữ liệu học sinh',
        bullets: [
          'Dữ liệu lớp học và điểm số học sinh chỉ phục vụ trực tiếp việc nhập điểm, theo dõi kết quả và xuất bảng điểm của chính giáo viên quản lý lớp đó.',
          'Toàn bộ 25 bảng dữ liệu trên PostgreSQL bật Row Level Security (RLS), cách ly tuyệt đối theo tài khoản giáo viên (`auth.uid()`). Quản trị viên EduFlow không truy cập danh sách học sinh hay giáo án cá nhân nếu không có mục đích hỗ trợ hợp lệ.',
          'Dữ liệu học sinh KHÔNG được chia sẻ với bên thứ ba cho mục đích quảng cáo và KHÔNG được gửi sang Google Gemini AI.',
        ],
      },
      {
        heading: 'Lưu trữ, xóa dữ liệu và lưu ý pháp lý dữ liệu trẻ em',
        bullets: [
          'Giáo viên có thể tự sửa, xuất Excel hoặc xóa danh sách lớp/học sinh bất kỳ lúc nào; các bản sao lưu nháp trình duyệt (LocalStorage) được giới hạn dung lượng và cách ly theo mã tài khoản.',
          'Vì dữ liệu học sinh phổ thông (dưới 16 tuổi) thuộc nhóm dữ liệu trẻ em nhạy cảm theo Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15, khuyến nghị chỉ nhập thông tin tối thiểu (họ tên/mã số lớp và điểm), không nhập thông tin nhạy cảm ngoài mục đích giảng dạy, và cần được tư vấn pháp lý trước khi triển khai quy mô trường học.',
        ],
      },
    ],
  },
  {
    id: 'trial_anti_abuse',
    shortTitle: 'Dùng thử & Chống lạm dụng',
    title: '7. Chính sách Dùng thử miễn phí, Khuyến mãi & Phòng chống lạm dụng (Bản dự thảo)',
    sections: [
      {
        heading: 'Quyền dùng thử EduFlow PLUS miễn phí 24 giờ',
        bullets: [
          'Tài khoản giáo viên đăng ký mới sau thời điểm chính sách được kích hoạt, đã xác minh email và đáp ứng điều kiện chống lạm dụng có thể được trải nghiệm EduFlow PLUS miễn phí trong 24 giờ liên tục với hạn mức AI dùng thử riêng (mặc định 10 lượt AI trong trọn 24 giờ, không cộng dồn và không reset qua ngày mới).',
          'Không cần cung cấp thẻ ngân hàng, không tự động gia hạn và không tự động thu phí khi kết thúc thời gian dùng thử. Khi hết 24 giờ, tài khoản tự động trở về gói FREE; toàn bộ tài liệu đã tạo vẫn được bảo toàn.',
          'Giáo viên có thể đăng ký gói BASIC hoặc PLUS bất kỳ lúc nào trong thời gian dùng thử (vẫn được hưởng ưu đãi khách hàng mới nếu đủ điều kiện). Quyền dùng thử miễn phí không quy đổi thành tiền khấu trừ.',
        ],
      },
      {
        heading: 'Phòng chống lạm dụng & tối thiểu hóa dữ liệu thiết bị',
        bullets: [
          'Để ngăn việc tạo nhiều tài khoản nhận dùng thử lặp lại gây quá tải tài nguyên AI, EduFlow chỉ sử dụng tín hiệu tối thiểu: địa chỉ email chuẩn hóa dạng băm mật mã một chiều (HMAC-SHA256 phía máy chủ), mã định danh phiên thiết bị ngẫu nhiên do máy chủ ký (không thu thập MAC Address, IMEI, serial ổ cứng hay fingerprint xâm phạm quyền riêng tư) và tín hiệu IP dạng băm rút gọn.',
          'Dữ liệu chống lạm dụng chỉ phục vụ duy nhất mục đích bảo vệ an toàn hệ thống và phòng chống gian lận ưu đãi, được tự động xóa sau thời hạn lưu giữ cấu hình (mặc định 365 ngày). TUYỆT ĐỐI KHÔNG sử dụng dữ liệu học sinh cho mục đích chống lạm dụng hay tiếp thị.',
          'Trường hợp nhiều giáo viên dùng chung máy tính hoặc mạng Wi-Fi trường học và bị hệ thống từ chối nhầm quyền dùng thử, giáo viên vẫn sử dụng gói FREE và mua gói dịch vụ bình thường, đồng thời có thể gửi yêu cầu xác minh trực tiếp trong mục Gói dịch vụ để Quản trị viên EduFlow kiểm tra và hỗ trợ.',
        ],
      },
      {
        heading: 'Điều kiện áp dụng chương trình khuyến mãi',
        bullets: [
          'Mỗi chương trình khuyến mãi chỉ áp dụng trong thời gian hiệu lực, đúng gói dịch vụ, đúng chu kỳ và đúng nhóm đối tượng (khách hàng mới, gia hạn cùng gói, nâng cấp BASIC lên PLUS hoặc khách hàng quay lại). Mặc định không cộng dồn nhiều mã ưu đãi.',
          'Giá ưu đãi cuối cùng luôn được máy chủ EduFlow xác minh và cố định tại thời điểm tạo đơn hàng.',
        ],
      },
    ],
  },
];

interface PolicyCenterModalProps {
  isOpen: boolean;
  initialPolicyId?: PolicyDocumentId;
  onClose: () => void;
}

export const PolicyCenterModal: React.FC<PolicyCenterModalProps> = ({
  isOpen,
  initialPolicyId = 'terms',
  onClose,
}) => {
  const [activeId, setActiveId] = useState<PolicyDocumentId>(initialPolicyId);

  useEffect(() => {
    if (isOpen) {
      setActiveId(initialPolicyId);
    }
  }, [isOpen, initialPolicyId]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const activeDoc =
    POLICY_DOCUMENTS.find((d) => d.id === activeId) ?? POLICY_DOCUMENTS[0];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/55 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="ef-modal-card w-full max-w-4xl rounded-xl bg-surface border border-border shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-2 bg-slate-50">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="h-4 w-4 text-primary shrink-0" />
            <h2 className="text-sm font-bold text-textPrimary truncate">
              Điều khoản &amp; Chính sách dịch vụ EduFlow
            </h2>
            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200 text-[10px] font-bold shrink-0">
              Bản dự thảo
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg hover:bg-slate-200/70 text-textSecondary cursor-pointer"
            aria-label="Đóng chính sách"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-4 py-2 bg-amber-50/90 border-b border-amber-200 text-[11px] text-amber-950 flex items-start gap-2">
          <AlertTriangle className="h-3.5 w-3.5 text-amber-700 shrink-0 mt-0.5" />
          <span>
            Đây là <strong>bản dự thảo chuẩn bị phát hành</strong>. Các thông tin pháp nhân, mã số thuế, kênh liên hệ chính thức và điều kiện hoàn tiền đang chờ Chủ dự án điền bổ sung và phê duyệt trước khi mở bán.
          </span>
        </div>

        <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
          <aside className="md:w-56 border-b md:border-b-0 md:border-r border-border bg-slate-50/60 p-2 flex md:flex-col gap-1 overflow-x-auto md:overflow-y-auto shrink-0">
            {POLICY_DOCUMENTS.map((doc) => (
              <button
                key={doc.id}
                type="button"
                onClick={() => setActiveId(doc.id)}
                className={`px-2.5 py-2 rounded-lg text-left text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap md:whitespace-normal transition cursor-pointer ${
                  doc.id === activeDoc.id
                    ? 'bg-primary text-white shadow-2xs'
                    : 'text-textSecondary hover:bg-slate-200/60 hover:text-textPrimary'
                }`}
              >
                <FileText className="h-3.5 w-3.5 shrink-0" />
                <span>{doc.shortTitle}</span>
              </button>
            ))}
          </aside>

          <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs text-textPrimary">
            <h3 className="text-sm font-extrabold text-textPrimary">{activeDoc.title}</h3>
            {activeDoc.sections.map((sec) => (
              <div key={sec.heading} className="space-y-1.5">
                <h4 className="text-xs font-bold text-primary">{sec.heading}</h4>
                <ul className="list-disc pl-4 space-y-1 text-textSecondary leading-relaxed">
                  {sec.bullets.map((b, idx) => (
                    <li key={idx}>{b}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
