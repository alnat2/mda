import { cn } from "@/lib/utils";

type LogoProps = {
  className?: string;
};

export function Logo({ className }: LogoProps) {
  return (
    <svg
      className={cn("size-14 shrink-0 overflow-visible", className)}
      viewBox="-8 -8 56 56"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="mda"
    >
      <circle cx="20" cy="20" r="20" fill="var(--input)" />
      <path
        d="M4.06 31L-0.29 31L-0.29 12.86L-0.90 12.86L-0.45 8.60L2.56 8.60L5.73 8.57L7.26 20.66L8.83 8.60L14.85 8.60L14.85 31L10.50 31L10.50 17.62L8.80 27.80L5.76 27.80L4.06 17.62L4.06 31M27.36 13.18L27.36 26.42Q27.36 28.86 26.29 29.93Q25.22 31 22.75 31L16.74 31L16.74 12.86L16.13 12.86L16.58 8.60L22.75 8.60Q25.22 8.60 26.29 9.66Q27.36 10.71 27.36 13.18M21.09 26.74L22.85 26.74Q23.01 26.74 23.01 26.58L23.01 13.02Q23.01 12.86 22.85 12.86L21.09 12.86L21.09 26.74M32.96 31L28.64 31L31.30 12.86L30.62 12.86L31.07 8.60L38.53 8.60L41.82 31L37.50 31L37.02 27.80L33.44 27.80L32.96 31M35.23 15.54L34.05 23.54L36.42 23.54"
        fill="var(--muted-foreground)"
      />
      <g transform="translate(20.43, 19.39) rotate(17.52, 14, 14)">
        <path
          d="M23.4325 19.8333C24.0158 18.0833 24.5001 15.6762 24.5001 13.9999C24.5001 8.20093 19.7991 3.49992 14.0001 3.49992C8.20111 3.49992 3.5001 8.20093 3.5001 13.9999C3.5001 15.6762 3.9844 18.0833 4.56774 19.8333"
          stroke="var(--primary)"
          strokeWidth="1.5625"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M10.4726 22.8717L8.44503 17.0481C8.22901 16.5044 7.53869 16.2319 6.97079 16.368C5.20851 16.9555 4.25394 18.8671 4.83869 20.6377L5.3497 22.1851C5.93445 23.9556 7.83708 24.9147 9.59936 24.3272C10.1372 24.0982 10.6219 23.438 10.4726 22.8717Z"
          fill="var(--primary)"
          stroke="var(--primary)"
          strokeWidth="2.34375"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M17.5275 22.8717L19.555 17.0482C19.7711 16.5044 20.4614 16.232 21.0293 16.368C22.7916 16.9555 23.7462 18.8671 23.1614 20.6378L22.6504 22.1851C22.0657 23.9556 20.163 24.9148 18.4007 24.3272C17.8629 24.0982 17.3781 23.438 17.5275 22.8717Z"
          fill="var(--primary)"
          stroke="var(--primary)"
          strokeWidth="2.34375"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
      <path
        transform="translate(30.624, 8.6)"
        d="M4.37598 6.8999L0.672 4.256H0L0.448 0H7.904L11.2 22.4H7.904L6.87598 19.3999L3.87598 14.8999H5.37598L4.37598 6.8999Z"
        fill="var(--muted-foreground)"
      />
    </svg>
  );
}
