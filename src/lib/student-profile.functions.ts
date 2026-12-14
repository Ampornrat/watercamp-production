import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

export const getStudentProfile = createServerFn({ method: 'GET' })
  .inputValidator((d: unknown) => d as { email: string })
  .handler(async ({ data }) => {
    const pool = (await import('@/lib/db.server')).default
    const email = data.email.trim().toLowerCase()

    const [profileRows] = await pool.query(
      `SELECT sp.*, i.institute AS institute_name
       FROM student_profiles sp
       LEFT JOIN institutes_tab i ON i.id = sp.institute_id
       WHERE sp.email = ? LIMIT 1`,
      [email]
    )
    let profile = (profileRows as any[])[0] ?? null

    // Student may have logged in via registrations.guest_email without a student_profiles row yet
    if (!profile) {
      const [guestRows] = await pool.query(
        `SELECT LOWER(guest_email) AS email, guest_name AS full_name FROM registrations WHERE LOWER(guest_email) = ? LIMIT 1`,
        [email]
      )
      const guest = (guestRows as any[])[0]
      if (!guest) return null
      profile = { email: guest.email, full_name: guest.full_name ?? null, institute_name: null }
    }

    const [regRows] = await pool.query(
      `SELECT r.id, r.approval_status, r.completion_status, r.self_confirmed_at, r.created_at,
              t.title AS training_title, t.start_date, t.end_date, t.course_type,
              COALESCE(ts.online_url, t.online_url) AS online_url,
              COALESCE(ts.start_datetime, t.start_date) AS session_start,
              COALESCE(ts.end_datetime, t.end_date) AS session_end,
              ts.region AS session_region
       FROM registrations r
       JOIN trainings t ON t.id = r.training_id
       LEFT JOIN training_sessions ts ON ts.id = r.session_id
       WHERE LOWER(r.guest_email) = ?
       ORDER BY r.created_at DESC`,
      [email]
    )

    const [teamRows] = await pool.query(
      `SELECT ct.id, ct.team_name, ct.campaign_name, ct.round1_status,
              CASE WHEN LOWER(ct.leader_email) = ? THEN 'leader' ELSE 'member' END AS role,
              (SELECT COUNT(*) FROM contest_submissions cs
               WHERE cs.team_id = ct.id AND cs.submission_type = 'original') > 0 AS has_original_submission,
              (SELECT COUNT(*) FROM contest_scores_r2 csr
               WHERE csr.team_id = ct.id AND csr.comment IS NOT NULL AND csr.comment != '') > 0 AS has_judge_comments,
              (SELECT COUNT(*) FROM contest_scores_r2 csr
               WHERE csr.team_id = ct.id) AS judge_count,
              (SELECT GROUP_CONCAT(CONCAT(csr.judge_name, '|||', csr.comment) ORDER BY csr.submitted_at SEPARATOR ';;;')
               FROM contest_scores_r2 csr
               WHERE csr.team_id = ct.id AND csr.comment IS NOT NULL AND csr.comment != '') AS judge_comments_raw,
              (SELECT cs.file_name FROM contest_submissions cs
               WHERE cs.team_id = ct.id AND cs.submission_type = 'original'
               ORDER BY cs.created_at DESC LIMIT 1) AS latest_file_name,
              (SELECT cs.file_url FROM contest_submissions cs
               WHERE cs.team_id = ct.id AND cs.submission_type = 'original'
               ORDER BY cs.created_at DESC LIMIT 1) AS latest_file_url,
              (SELECT cs.storyboard_file_name FROM contest_submissions cs
               WHERE cs.team_id = ct.id AND cs.submission_type = 'original'
               ORDER BY cs.created_at DESC LIMIT 1) AS latest_storyboard_file_name,
              (SELECT cs.storyboard_url FROM contest_submissions cs
               WHERE cs.team_id = ct.id AND cs.submission_type = 'original'
               ORDER BY cs.created_at DESC LIMIT 1) AS latest_storyboard_url
       FROM contest_teams ct
       WHERE LOWER(ct.leader_email) = ?
       UNION
       SELECT ct.id, ct.team_name, ct.campaign_name, ct.round1_status, 'member' AS role,
              (SELECT COUNT(*) FROM contest_submissions cs
               WHERE cs.team_id = ct.id AND cs.submission_type = 'original') > 0 AS has_original_submission,
              (SELECT COUNT(*) FROM contest_scores_r2 csr
               WHERE csr.team_id = ct.id AND csr.comment IS NOT NULL AND csr.comment != '') > 0 AS has_judge_comments,
              (SELECT COUNT(*) FROM contest_scores_r2 csr
               WHERE csr.team_id = ct.id) AS judge_count,
              (SELECT GROUP_CONCAT(CONCAT(csr.judge_name, '|||', csr.comment) ORDER BY csr.submitted_at SEPARATOR ';;;')
               FROM contest_scores_r2 csr
               WHERE csr.team_id = ct.id AND csr.comment IS NOT NULL AND csr.comment != '') AS judge_comments_raw,
              (SELECT cs.file_name FROM contest_submissions cs
               WHERE cs.team_id = ct.id AND cs.submission_type = 'original'
               ORDER BY cs.created_at DESC LIMIT 1) AS latest_file_name,
              (SELECT cs.file_url FROM contest_submissions cs
               WHERE cs.team_id = ct.id AND cs.submission_type = 'original'
               ORDER BY cs.created_at DESC LIMIT 1) AS latest_file_url,
              (SELECT cs.storyboard_file_name FROM contest_submissions cs
               WHERE cs.team_id = ct.id AND cs.submission_type = 'original'
               ORDER BY cs.created_at DESC LIMIT 1) AS latest_storyboard_file_name,
              (SELECT cs.storyboard_url FROM contest_submissions cs
               WHERE cs.team_id = ct.id AND cs.submission_type = 'original'
               ORDER BY cs.created_at DESC LIMIT 1) AS latest_storyboard_url
       FROM contest_team_members ctm
       JOIN contest_teams ct ON ct.id = ctm.team_id
       WHERE LOWER(ctm.member_email) = ?
       LIMIT 1`,
      [email, email, email]
    )
    const rawTeam = (teamRows as any[])[0] ?? null
    const contestTeam = rawTeam ? {
      ...rawTeam,
      has_original_submission: Boolean(rawTeam.has_original_submission),
      has_judge_comments: Boolean(rawTeam.has_judge_comments),
      judge_count: Number(rawTeam.judge_count ?? 0),
      judge_comments: rawTeam.judge_comments_raw
        ? (rawTeam.judge_comments_raw as string).split(';;;').map((c: string) => {
            const idx = c.indexOf('|||')
            return { judge_name: c.slice(0, idx), comment: c.slice(idx + 3) }
          })
        : [] as { judge_name: string; comment: string }[],
      latest_file_name: rawTeam.latest_file_name as string | null,
      latest_file_url: rawTeam.latest_file_url as string | null,
      latest_storyboard_file_name: rawTeam.latest_storyboard_file_name as string | null,
      latest_storyboard_url: rawTeam.latest_storyboard_url as string | null,
    } : null

    return {
      ...profile,
      registrations: regRows as {
        id: string
        approval_status: string
        completion_status: string
        created_at: string
        training_title: string
        start_date: string
        end_date: string
        course_type: string
      }[],
      contestTeam: contestTeam as {
        id: string
        team_name: string
        campaign_name: string
        round1_status: 'pending' | 'approved' | 'rejected'
        role: 'leader' | 'member'
        has_original_submission: boolean
        has_judge_comments: boolean
        judge_count: number
        judge_comments: { judge_name: string; comment: string }[]
        latest_file_name: string | null
        latest_file_url: string | null
        latest_storyboard_file_name: string | null
        latest_storyboard_url: string | null
      } | null,
    }
  })

export const confirmAttendance = createServerFn({ method: 'POST' })
  .inputValidator((d: unknown) => d as { registration_id: string; student_email: string })
  .handler(async ({ data }) => {
    const pool = (await import('@/lib/db.server')).default
    const email = data.student_email.trim().toLowerCase()

    const [rows] = await pool.query(
      `SELECT id, approval_status, completion_status, self_confirmed_at
       FROM registrations WHERE id = ? AND LOWER(guest_email) = ? LIMIT 1`,
      [data.registration_id, email]
    )
    const reg = (rows as any[])[0]
    if (!reg) throw new Error('ไม่พบข้อมูลการลงทะเบียน')
    if (reg.approval_status !== 'approved') throw new Error('การลงทะเบียนยังไม่ได้รับการอนุมัติ')
    if (reg.completion_status !== 'enrolled') throw new Error('ไม่สามารถยืนยันได้ในขณะนี้')
    if (reg.self_confirmed_at) throw new Error('ยืนยันการเข้าเรียนไปแล้ว')

    await pool.query(
      `UPDATE registrations SET self_confirmed_at = NOW() WHERE id = ?`,
      [data.registration_id]
    )
    return { ok: true }
  })

export const upsertStudentProfile = createServerFn({ method: 'POST' })
  .inputValidator((d: unknown) =>
    z.object({
      email: z.string().email().max(255),
      full_name: z.string().max(255),
      gender: z.string().max(50).optional(),
      age: z.number().int().optional(),
      education_level: z.string().max(100).optional(),
      field_of_study: z.string().max(255).nullable().optional(),
      participant_status: z.string().max(100).optional(),
      institute_id: z.string().uuid().optional(),
    }).parse(d)
  )
  .handler(async ({ data }) => {
    const pool = (await import('@/lib/db.server')).default
    const { randomUUID } = await import('crypto')
    const email = data.email.trim().toLowerCase()

    await pool.query(
      `INSERT INTO student_profiles
         (id, email, full_name, gender, age, education_level, field_of_study, participant_status, institute_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         full_name = VALUES(full_name),
         gender = VALUES(gender),
         age = VALUES(age),
         education_level = VALUES(education_level),
         field_of_study = VALUES(field_of_study),
         participant_status = VALUES(participant_status),
         institute_id = VALUES(institute_id),
         updated_at = NOW()`,
      [
        randomUUID(), email,
        data.full_name, data.gender ?? null, data.age ?? null,
        data.education_level ?? null, data.field_of_study ?? null,
        data.participant_status ?? null, data.institute_id ?? null,
      ]
    )
    return { ok: true }
  })
