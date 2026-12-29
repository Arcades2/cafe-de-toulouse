# Domain decisions

Why the code does what its names cannot say, by file.

- `src/domain/images/operations/store-image.server.ts`: `sharp` may only load
  JPEG, PNG and WebP, for the whole process: its other decoders never see an
  unknown file. The dimensions come from the header, read without the pixel
  limit so that a file over it is told apart from an unreadable one;
  `limitInputPixels` holds it again when decoding. `failOn: "error"` accepts
  the harmless defects some phones write in a JPEG, which the default refuses;
  a truncated file is still refused. Only `sharp`'s failures become "format not
  accepted", with their reason in the log: a disk that fails stays unexpected.
  A very tall image is narrower than its size's name, since WebP stops at
  16,383 px. The dimensions stored are those of the original, once upright.
- `src/domain/images/files.server.ts`: files are flushed to disk before the row
  is inserted, so that a power cut does not leave a row with empty files. The schema lets
  through a UUID and a known width only: no path, nor `original`, reaches the
  disk. `imageDirectory` refuses anything but a UUID, whoever calls it.
  `listImageDirectories` uses `lstat`: a symbolic link is not a folder of
  images, whatever it points to.
- `src/domain/images/operations/delete-image.server.ts`: the files deleted are
  those of the id Postgres returns, in lowercase like the folder, not of the id
  received, which may be in capitals.
- `src/domain/images/operations/delete-orphaned-images.server.ts`: folders are
  listed before the database is read, and all of it is read before the first
  deletion: an error deletes nothing. A save inserts its row seconds after its
  folder, so 24 hours leaves a wide margin. The age is the folder's `mtime`,
  which a copy that keeps dates (`cp -a`) keeps too. A folder that cannot be
  deleted does not stop the others.
