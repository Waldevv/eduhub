import Image from 'next/image';
import { modalImages, type ModalImageKey } from '@/lib/modal-images';

/** Ilustração decorativa de um modal de confirmação, centralizada entre o título e o texto. */
export function ModalIllustration({ name }: { name: ModalImageKey }) {
  const image = modalImages[name];
  return (
    <Image
      src={image.src}
      alt=""
      aria-hidden="true"
      width={image.width}
      height={image.height}
      className="mx-auto h-auto w-full max-w-[260px] select-none"
      draggable={false}
    />
  );
}
