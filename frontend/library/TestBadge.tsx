import i18n from '../i18n';
import { Badge } from '../components/Badge';
import { Icon } from './LibrarySidebar';

// Marks a test file or print the same way everywhere.
export const TestBadge = () => (
  <Badge className="test-badge">
    <Icon name="flask" />
    {i18n.t('Test')}
  </Badge>
);
