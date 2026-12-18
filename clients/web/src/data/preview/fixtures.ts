/* Deterministic preview fixture people for the design lab specimens. */

export type PreviewPresence = "online" | "away" | "busy" | "offline";

export interface PreviewUser {
  id: string;
  name: string;
  handle: string;
  initials: string;
  color: string;
  presence: PreviewPresence;
  role?: string;
}

export const currentUser: PreviewUser = {
  id: "alex",
  name: "Alex Kim",
  handle: "alex",
  initials: "AK",
  color: "#3b5bdb",
  presence: "online",
  role: "Design lead",
};

export const users: PreviewUser[] = [
  currentUser,
  {
    id: "maya",
    name: "Maya Chen",
    handle: "maya",
    initials: "MC",
    color: "#c2255c",
    presence: "online",
    role: "Design systems",
  },
  {
    id: "jonas",
    name: "Jonas Berg",
    handle: "jonas",
    initials: "JB",
    color: "#0b7285",
    presence: "online",
    role: "Staff engineer",
  },
  {
    id: "priya",
    name: "Priya Nair",
    handle: "priya",
    initials: "PN",
    color: "#6741d9",
    presence: "away",
    role: "Product manager",
  },
  {
    id: "theo",
    name: "Theo Lindqvist",
    handle: "theo",
    initials: "TL",
    color: "#d9480f",
    presence: "online",
    role: "Frontend",
  },
  {
    id: "sofia",
    name: "Sofia Almeida",
    handle: "sofia",
    initials: "SA",
    color: "#2b8a3e",
    presence: "busy",
    role: "Motion design",
  },
  {
    id: "daniel",
    name: "Daniel Okafor",
    handle: "daniel",
    initials: "DO",
    color: "#495057",
    presence: "offline",
    role: "Platform",
  },
  {
    id: "lena",
    name: "Lena Fischer",
    handle: "lena",
    initials: "LF",
    color: "#862e9c",
    presence: "online",
    role: "Quality",
  },
  {
    id: "marcus",
    name: "Marcus Webb",
    handle: "marcus",
    initials: "MW",
    color: "#c92a2a",
    presence: "offline",
    role: "Infrastructure",
  },
  {
    id: "ines",
    name: "Inés Duarte",
    handle: "ines",
    initials: "ID",
    color: "#0c8599",
    presence: "online",
    role: "Research",
  },
  {
    id: "kenji",
    name: "Kenji Sato",
    handle: "kenji",
    initials: "KS",
    color: "#b45309",
    presence: "busy",
    role: "iOS",
  },
  {
    id: "ada",
    name: "Ada Nowak",
    handle: "ada",
    initials: "AN",
    color: "#5f3dc4",
    presence: "away",
    role: "Documentation",
  },
];
