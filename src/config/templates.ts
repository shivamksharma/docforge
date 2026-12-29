/**
 * Built-in product templates. These are the ONLY hardcoded template contents in
 * the app; they are seeded once into IndexedDB by the database migration and
 * then read live through the TemplateRepository.
 */
export interface BuiltInTemplateDefinition {
  id: string;
  name: string;
  description: string;
  category: "starter" | "scientific";
  content: string;
}

export const SAMPLE_TEMPLATE_ID = "builtin-starter-sample";

const SAMPLE_DOCUMENT = `# The hidden cost of context switching

Small teams lose momentum in the gaps between tasks. A lightweight operating system for focus can help.

## Three signals worth watching

- **Fragmentation** — too many open loops create invisible drag.
- **Latency** — decisions get slower as context decays.
- **Re-entry cost** — restarting is more expensive than it looks.

> Protect the first hour of the day for the work that compounds.

### A simple model

The expected output of a focused block is $O = t \\times d$, where $t$ is time and $d$ is decision quality.

| Signal | Healthy | Risky |
| --- | --- | --- |
| Open loops | 3–5 | 10+ |
| Meeting load | < 30% | > 50% |
| Deep work | 2 blocks | 0 blocks |

\`\`\`js
const focus = ({ time, quality }) => time * quality;
const blockScore = focus({ time: 90, quality: 0.92 });
export const readyForDeepWork = blockScore >= 60;
\`\`\`

A good system does not ask for more discipline. It makes the next right action obvious.`;

export const BUILT_IN_TEMPLATES: readonly BuiltInTemplateDefinition[] = [
  {
    id: SAMPLE_TEMPLATE_ID,
    name: "Starter sample",
    description:
      "A complete sample document with headings, lists, a table, code, and math.",
    category: "starter",
    content: SAMPLE_DOCUMENT,
  },
  {
    id: "builtin-hydrogen-atom",
    name: "Hydrogen atom",
    description: "Schrödinger equation, energy levels, and state vectors.",
    category: "scientific",
    content: `# Hydrogen atom

The time-independent Schrödinger equation is:

$$\\hat{H}\\psi = E\\psi$$

The hydrogen energy levels are:

$$E_n = -\\frac{13.6\\,eV}{n^2}, \\quad n=1,2,3,\\ldots$$

A state vector can be represented by:

$$\\psi = \\begin{matrix} c_1 & c_2 \\\\ c_3 & c_4 \\end{matrix}$$`,
  },
  {
    id: "builtin-maxwell-equations",
    name: "Maxwell equations",
    description: "Differential and integral forms of Maxwell's equations.",
    category: "scientific",
    content: `# Maxwell equations

$$\\nabla \\cdot \\mathbf{E} = \\frac{\\rho}{\\epsilon_0}$$

$$\\nabla \\times \\mathbf{B} = \\mu_0\\mathbf{J} + \\mu_0\\epsilon_0\\frac{\\partial \\mathbf{E}}{\\partial t}$$

$$\\int_{V} \\rho\\,dV = \\oint_{\\partial V} \\mathbf{E}\\cdot d\\mathbf{A}$$`,
  },
  {
    id: "builtin-fourier-analysis",
    name: "Fourier analysis",
    description: "Fourier transform pair and a power series identity.",
    category: "scientific",
    content: `# Fourier analysis

$$F(\\omega) = \\int_{-\\infty}^{\\infty} f(t)e^{-i\\omega t}dt$$

$$f(t) = \\frac{1}{2\\pi}\\int_{-\\infty}^{\\infty}F(\\omega)e^{i\\omega t}d\\omega$$

$$\\sum_{n=0}^{\\infty} \\frac{x^n}{n!} = e^x$$`,
  },
];
