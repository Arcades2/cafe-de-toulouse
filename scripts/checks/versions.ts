import { readFileSync } from "node:fs";

type VersionSource = {
  file: string;
  pattern: RegExp;
};

type Pair = {
  name: string;
  left: VersionSource;
  right: VersionSource;
};

const pairs: Array<Pair> = [
  {
    name: "Node",
    left: { file: "Dockerfile", pattern: /^FROM node:(\S+)/m },
    right: { file: "Dockerfile.production", pattern: /^FROM node:(\S+)/m },
  },
  {
    name: "Node",
    left: { file: "Dockerfile", pattern: /^FROM node:(\S+)/m },
    right: { file: "deploy/test/Dockerfile", pattern: /^FROM node:(\S+)/m },
  },
  {
    name: "Postgres",
    left: { file: "docker-compose.yml", pattern: /image: postgres:(\S+)/ },
    right: {
      file: "deploy/production/compose.yml",
      pattern: /image: postgres:(\S+)/,
    },
  },
  {
    name: "Postgres",
    left: { file: "docker-compose.yml", pattern: /image: postgres:(\S+)/ },
    right: {
      file: "deploy/preproduction/compose.yml",
      pattern: /image: postgres:(\S+)/,
    },
  },
  {
    name: "Playwright",
    left: {
      file: "docker-compose.yml",
      pattern: /image: mcr\.microsoft\.com\/playwright:v(\d+\.\d+\.\d+)-/,
    },
    right: {
      file: "package.json",
      pattern: /"@playwright\/test": "(\d+\.\d+\.\d+)"/,
    },
  },
];

const readVersion = ({ file, pattern }: VersionSource): string => {
  const version = pattern.exec(readFileSync(file, "utf8"))?.[1];
  if (version === undefined) {
    throw new Error(`${file}: no version matches ${pattern}`);
  }
  return version;
};

const mismatches = pairs.flatMap(({ name, left, right }) => {
  const leftVersion = readVersion(left);
  const rightVersion = readVersion(right);
  return leftVersion === rightVersion
    ? []
    : [
        `${name}: ${left.file} has ${leftVersion}, ${right.file} has ${rightVersion}`,
      ];
});

if (mismatches.length > 0) {
  process.stderr.write(`Versions differ:\n${mismatches.join("\n")}\n`);
  process.exitCode = 1;
}
