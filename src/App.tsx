/**
 * Clockie m2 — Root Application Shell
 *
 * Purpose:
 * - Mounts the dependency-injection ServicesProvider around the declarative DownloaderCard view.
 */

import {ServicesProvider} from './state/ServicesContext';
import {DownloaderCard} from './ui/DownloaderCard';

export default function App() {
  return (
    <ServicesProvider>
      <DownloaderCard />
    </ServicesProvider>
  );
}
