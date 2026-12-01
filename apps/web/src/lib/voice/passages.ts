/**
 * Read-aloud passages for voice samples. Each one mixes statements, a question and an exclamation,
 * so the clone hears rising and falling intonation. The Vietnamese set covers all six tones.
 */
export const PASSAGES: Record<"en" | "vi", string[]> = {
  en: [
    "Every Sunday morning we drove out to the beach before the crowds arrived. Dad packed the thermos, Mum found the good towels, and somebody always forgot the hats. Do you remember the year the wind took the umbrella halfway to the jetty? We laughed about that for weeks!",
    "When I was young, the kitchen was the loudest room in the house. There was the radio, the kettle, and my grandmother telling us to wash our hands. She cooked without measuring anything. If you asked for the recipe, she just smiled and said, a little of this, a little of that.",
    "I want you to know how proud I am of you. Not because of a job or a certificate, but because of the way you treat people. You listen. You show up. That matters more than anything you could ever buy. Now, have you eaten yet? There is soup on the stove.",
    "The old house had a lemon tree by the back fence and a gate that never quite closed. In summer the evenings stretched on forever. We played cricket until it was too dark to see the ball, then argued about who was out. Honestly, it was always your uncle.",
    "Here is a bit of advice from someone who learned it the hard way. Save a little every week. Call your mother. Fix the small things before they become big things. And when you are not sure what to do, sleep on it. The answer is usually clearer in the morning.",
    "Thirty-three thousand kilometres on that old car, and it never once let us down. Well, almost never. There was that time near Bathurst in the pouring rain. Your aunt held the torch, I held the spanner, and the two of you sang every song you knew.",
  ],
  vi: [
    "Mỗi sáng chủ nhật, cả nhà mình hay ra chợ sớm. Mẹ mua rau, bố ghé quán cà phê quen, còn mấy đứa nhỏ thì đòi ăn bánh cuốn. Con còn nhớ cái lần trời mưa to, cả nhà trú dưới mái hiên cười mãi không thôi không?",
    "Hồi nhỏ, căn bếp là nơi ồn ào nhất trong nhà. Tiếng radio, tiếng nồi niêu, rồi tiếng bà nội nhắc rửa tay trước khi ăn. Bà nấu ăn chẳng bao giờ cân đo. Hỏi công thức thì bà chỉ cười: cứ nêm vừa ăn là được!",
    "Bố muốn con biết là bố rất tự hào về con. Không phải vì bằng cấp hay công việc, mà vì cách con đối xử với mọi người. Con biết lắng nghe, biết quan tâm. Mà con đã ăn cơm chưa đấy? Trên bếp vẫn còn nồi canh nóng.",
    "Ngôi nhà cũ có cây khế ở góc vườn và cái cổng sắt kêu cót két. Mùa hè, buổi chiều dài lê thê. Bọn trẻ chơi đá bóng đến tối mịt, rồi cãi nhau xem ai thắng. Nói thật, lần nào chú út cũng ăn gian!",
    "Đây là lời khuyên của người đã từng vấp ngã. Mỗi tuần để dành một ít. Nhớ gọi điện cho mẹ. Sửa những chuyện nhỏ trước khi nó thành chuyện lớn. Còn khi chưa biết phải làm gì, cứ ngủ một giấc đã. Sáng ra mọi thứ sẽ rõ ràng hơn.",
    "Tết năm ấy, cả họ về quê đông đủ. Ông ngồi gói bánh chưng, bà lo mâm ngũ quả, còn lũ cháu chạy khắp sân xin lì xì. Giờ nghĩ lại, những ngày giản dị ấy mới thật sự là hạnh phúc, phải không con?",
  ],
};
