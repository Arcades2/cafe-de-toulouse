export default function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className="mt-20 border-t px-4 pb-14 pt-10 ">
      <div className="page-wrap flex flex-col items-center justify-between gap-4 text-center sm:flex-row sm:text-left">
        <p className="m-0 text-sm">
          &copy; {year} Café de Toulouse. All rights reserved.
        </p>
      </div>
      <div className="mt-4 flex justify-center gap-4">
        <a
          className="rounded-xl p-2 transition"
          href="https://instagram.com/cafe_de_toulouse"
          rel="noreferrer"
          target="_blank"
        >
          <span className="sr-only">
            Suivez le Café de Toulouse sur Instagram
          </span>

          <svg
            aria-hidden="true"
            className="size-12 fill-white"
            viewBox="0 0 24 24"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path d="M7.8 2h8.4A5.8 5.8 0 0 1 22 7.8v8.4a5.8 5.8 0 0 1-5.8 5.8H7.8A5.8 5.8 0 0 1 2 16.2V7.8A5.8 5.8 0 0 1 7.8 2Zm0 2A3.8 3.8 0 0 0 4 7.8v8.4A3.8 3.8 0 0 0 7.8 20h8.4a3.8 3.8 0 0 0 3.8-3.8V7.8A3.8 3.8 0 0 0 16.2 4H7.8Zm4.2 3a5 5 0 1 1 0 10 5 5 0 0 1 0-10Zm0 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm5.25-3.5a1.25 1.25 0 1 1 0 2.5 1.25 1.25 0 0 1 0-2.5Z" />
          </svg>
        </a>
      </div>
    </footer>
  );
}
