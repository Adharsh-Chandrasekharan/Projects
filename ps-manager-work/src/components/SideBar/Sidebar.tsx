import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { HiHome } from 'react-icons/hi';
import { FiBookOpen, FiGift } from 'react-icons/fi';
import { TbUserEdit } from 'react-icons/tb';
import { FiLogOut } from 'react-icons/fi';
import { twMerge } from 'tailwind-merge';
import { IPC } from '../../../common/constants';
import Box from './Box';
import Library from './Library';
import SidebarItem from './SidebarItem';

function Sidebar() {
  const location = useLocation();

  const routes = useMemo(() => [
    { icon: HiHome, label: 'Home', active: location.pathname === '/' || location.pathname.startsWith('/console/'), href: '/' },
    { icon: FiBookOpen, label: 'Ledger', active: location.pathname === '/ledger', href: '/ledger' },
    { icon: FiGift, label: 'Add-ons', active: location.pathname === '/add-ons', href: '/add-ons' },
    { icon: TbUserEdit, label: 'Admin', active: location.pathname === '/admin', href: '/admin' },
  ], [location.pathname]);

  const signOut = async () => {
    try {
      await window.ipcRenderer.invoke(IPC.Logout);
    } finally {
      window.location.reload();
    }
  };

  return (
    <aside
      className={twMerge(
        'hidden h-full w-[280px] shrink-0 flex-col gap-y-3 overflow-hidden border-r border-neutral-900 bg-black p-3 md:flex',
      )}
    >
      <Box>
        <div className="flex flex-col gap-y-3 px-5 py-4">
          {routes.map((item) => <SidebarItem key={item.label} {...item} />)}
        </div>
      </Box>

      <Box className="min-h-0 flex-1 overflow-y-auto">
        <Library />
      </Box>

      <button
        type="button"
        onClick={signOut}
        className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-neutral-800 px-5 py-3 text-sm font-semibold text-neutral-300 transition hover:border-red-800 hover:bg-red-950/40 hover:text-white"
      >
        <FiLogOut size={18} />
        Sign out
      </button>
    </aside>
  );
}

export default Sidebar;
