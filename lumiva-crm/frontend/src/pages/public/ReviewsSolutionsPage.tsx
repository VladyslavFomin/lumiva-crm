import ModuleSolution from './ModuleSolution';
import { REVIEWS_T } from './reviewsSolutionText';

export default function ReviewsSolutionsPage() {
  return <ModuleSolution k="reviews" T={REVIEWS_T} url="crm.lumiva.agency/hotels/reviews" />;
}
