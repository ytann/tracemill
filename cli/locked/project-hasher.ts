import { ProjectHash } from '../checks/project-hash'
import type { Hasher } from './list-types'

/** the list's view of the project hash */
export class ProjectHasher implements Hasher {
  constructor(private readonly folder: string) {}

  project(): string {
    return ProjectHash.of(this.folder).hash
  }

  files(paths: string[]): string {
    return ProjectHash.ofFiles(this.folder, paths).hash
  }
}
