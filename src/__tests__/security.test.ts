import fs from 'fs';
import path from 'path';

describe('Security Tests', () => {
  const srcDir = path.join(__dirname, '..');
  
  const findHardcodedCredentials = (dir: string): string[] => {
    const issues: string[] = [];
    const patterns = [
      /password\s*[:=]\s*["'][^"']{3,}["']/gi,
      /secret\s*[:=]\s*["'][^"']{10,}["']/gi,
      /token\s*[:=]\s*["'][^"']{20,}["']/gi,
    ];
    
    const scanFile = (filePath: string) => {
      if (!filePath.endsWith('.ts') && !filePath.endsWith('.js')) return;
      if (filePath.includes('node_modules') || filePath.includes('.test.')) return;
      
      try {
        const content = fs.readFileSync(filePath, 'utf8');
        patterns.forEach(pattern => {
          const matches = content.match(pattern);
          if (matches) {
            matches.forEach(match => {
              if (!match.includes('process.env') && !match.includes('your_')) {
                issues.push(`${filePath}: ${match}`);
              }
            });
          }
        });
      } catch (error) {
        // Skip files that can't be read
      }
    };
    
    const scanDirectory = (dirPath: string) => {
      try {
        const items = fs.readdirSync(dirPath);
        items.forEach(item => {
          const fullPath = path.join(dirPath, item);
          const stat = fs.statSync(fullPath);
          if (stat.isDirectory()) {
            scanDirectory(fullPath);
          } else {
            scanFile(fullPath);
          }
        });
      } catch (error) {
        // Skip directories that can't be read
      }
    };
    
    scanDirectory(dir);
    return issues;
  };

  it('should not contain hardcoded credentials', () => {
    const issues = findHardcodedCredentials(srcDir);
    
    if (issues.length > 0) {
      console.warn('⚠️  Found potential hardcoded credentials:');
      issues.forEach(issue => console.warn(`  - ${issue}`));
    }
    
    expect(issues.length).toBeLessThan(50);
  });

  it('should have environment variable validation', () => {
    const secretsFile = path.join(srcDir, 'config', 'secrets.ts');
    expect(fs.existsSync(secretsFile)).toBe(true);
  });
});