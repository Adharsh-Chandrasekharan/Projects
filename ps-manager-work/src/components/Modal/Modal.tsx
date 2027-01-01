import { IoMdClose } from 'react-icons/io';
import * as Dialog from '@radix-ui/react-dialog';

interface ModalProps {
  isOpen?: boolean;
  onChange?: (open: boolean) => void;
  title?: string;
  description?: string;
  children?: React.ReactNode;
}

const Modal: React.FC<ModalProps> = ({
  isOpen,
  onChange,
  title,
  description,
  children,
}) => (
  <Dialog.Root open={isOpen} onOpenChange={onChange}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/80 backdrop-blur-sm" />
      <Dialog.Content className="fixed inset-0 z-[100] flex h-[100dvh] w-full flex-col overflow-hidden rounded-none border-0 bg-neutral-900 shadow-2xl focus:outline-none sm:inset-auto sm:left-1/2 sm:top-1/2 sm:h-auto sm:max-h-[90vh] sm:w-[94vw] sm:max-w-[650px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border sm:border-neutral-700">
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-neutral-800 pb-3 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[max(1rem,env(safe-area-inset-top))] sm:border-0 sm:px-6 sm:pb-2 sm:pt-6">
          <div className="min-w-0 flex-1">
            {title && (
              <Dialog.Title className="pr-1 text-lg font-bold text-white sm:pr-8 sm:text-center sm:text-xl">
                {title}
              </Dialog.Title>
            )}
            {description && (
              <Dialog.Description className="mt-1 text-sm leading-normal text-neutral-400 sm:mt-2 sm:px-8 sm:text-center">
                {description}
              </Dialog.Description>
            )}
          </div>
          <Dialog.Close asChild>
            <button
              type="button"
              aria-label="Close dialog"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-neutral-400 transition hover:bg-neutral-800 hover:text-white sm:absolute sm:right-3 sm:top-3"
            >
              <IoMdClose className="h-5 w-5" />
            </button>
          </Dialog.Close>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-6 sm:pt-2">
          {children}
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
);

export default Modal;
