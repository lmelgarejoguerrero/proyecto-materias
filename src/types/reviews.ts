export interface ForoReview {
  id: string;
  comment: string;
  difficulty: number | null;
  workload: number | null;
  usefulness: number | null;
  termTaken: string | null;
  createdAt: string | null;
  careerName: string | null;
}

export interface ForoReviewSummary {
  count: number;
  difficulty: number | null;
  workload: number | null;
  usefulness: number | null;
}

export interface ForoCourseReviews {
  courseId: string;
  url: string;
  available: boolean;
  reviews: ForoReview[];
  summary: ForoReviewSummary | null;
}
