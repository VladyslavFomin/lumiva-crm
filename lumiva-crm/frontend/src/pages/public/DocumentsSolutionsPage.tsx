import ModuleSolution from './ModuleSolution';
import { DOCUMENTS_T } from './documentsSolutionText';

export default function DocumentsSolutionsPage() {
  return <ModuleSolution k="documents" T={DOCUMENTS_T} url="crm.lumiva.agency/esign" />;
}
