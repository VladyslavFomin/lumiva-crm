import ModuleSolution from './ModuleSolution';
import { PMS_T } from './pmsSolutionText';

export default function PmsSolutionsPage() {
  return <ModuleSolution k="pms" T={PMS_T} url="crm.lumiva.agency/hotels/rack" byRequest />;
}
