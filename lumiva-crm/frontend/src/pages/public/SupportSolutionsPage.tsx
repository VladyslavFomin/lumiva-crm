import ModuleSolution from './ModuleSolution';
import { SUPPORT_T } from './supportSolutionText';

export default function SupportSolutionsPage() {
  return <ModuleSolution k="support" T={SUPPORT_T} url="crm.lumiva.agency/helpdesk" byRequest />;
}
