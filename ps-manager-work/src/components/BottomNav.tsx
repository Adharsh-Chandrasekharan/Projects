import { Link, useLocation } from 'react-router-dom';
import { HiHome } from 'react-icons/hi';
import { FiBookOpen, FiGift } from 'react-icons/fi';
import { TbUserEdit } from 'react-icons/tb';
import { IconType } from 'react-icons';

interface NavEntry {
  icon: IconType;
  label: string;
  href: string;
  active: boolean;
}

const BottomNav: React.FC = () => {
  const location = useLocation();

  const items: NavEntry[] = [
    {
      icon: HiHome,
      label: 'Home',
      href: '/',
      active: location.pathname === '/' || location.pathname.startsWith('/console/'),
    },
    {
      icon: FiGift,
      label: 'Add-ons',
      href: '/add-ons',
      active: location.pathname === '/add-ons',
    },
    {
      icon: FiBookOpen,
      label: 'Ledger',
      href: '/ledger',
      active: location.pathname === '/ledger',
    },
    {
      icon: TbUserEdit,
      label: 'Admin',
      href: '/admin',
      active: location.pathname === '/admin',
    },
  ];

  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-neutral-800 bg-neutral-950/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      <div className="grid h-16 grid-cols-4">
        {items.map((item) => {
          const Icon = item.icon;

          return (
            <Link
              key={item.label}
              to={item.href}
              aria-current={item.active ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
                item.active
                  ? 'text-sky-300'
                  : 'text-neutral-500 hover:text-neutral-200'
              }`}
            >
              <span
                className={`flex h-8 w-14 items-center justify-center rounded-full ${
                  item.active ? 'bg-sky-500/15' : ''
                }`}
              >
                <Icon size={21} />
              </span>
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
};

export default BottomNav;
