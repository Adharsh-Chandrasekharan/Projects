import { twMerge } from 'tailwind-merge';
import { useNavigate } from 'react-router-dom';
import { RxCaretLeft, RxCaretRight } from 'react-icons/rx';
import RefreshButton from './RefreshButton';

interface HeaderProps {
  children?: React.ReactNode;
  className?: string;
}

const Header: React.FC<HeaderProps> = ({ children, className }) => {
  const navigate = useNavigate();

  return (
    <div
      className={twMerge(
        'relative h-fit min-w-0 bg-gradient-to-b from-red-800 p-3 sm:p-6',
        className,
      )}
    >
      <div className="mb-3 hidden w-full items-center justify-between gap-3 md:mb-4 md:flex">
        <div className="flex items-center gap-x-2">
          <button
            type="button"
            aria-label="Go back"
            onClick={() => navigate(-1)}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-black transition hover:opacity-75"
          >
            <RxCaretLeft className="text-white" size={30} />
          </button>

          <button
            type="button"
            aria-label="Go forward"
            onClick={() => navigate(1)}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-black transition hover:opacity-75"
          >
            <RxCaretRight className="text-white" size={30} />
          </button>
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <RefreshButton />
        </div>
      </div>

      <div className="absolute right-3 top-3 z-10 sm:right-6 sm:top-6 md:hidden">
        <RefreshButton />
      </div>

      {children}
    </div>
  );
};

export default Header;
